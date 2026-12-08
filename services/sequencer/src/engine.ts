/**
 * Batch engine. Holds only ciphertexts, order ids, account ids and public aggregates.
 *
 * Clock: every BATCH_MS the open batch closes and a new one opens (with a fresh reference
 * price P0), so batch N+1 collects while N clears. A batch with 1..MIN_ORDERS−1 orders stays
 * open ("rolls over") up to ROLLOVER_MAX_MS, then expires with no fills. Empty batches still
 * take an id, so batch ids are contiguous for on-chain commits.
 *
 * Clearing, funding and node updates run in ONE serial queue, so all 3 nodes see the same
 * sequence. Privacy rules enforced here and on the nodes:
 *  - each batch is summed over one fixed order set, never re-summed over a subset;
 *  - if any node lacks an order, the whole batch expires (no partial retries).
 */

import { createHash } from "node:crypto";
import {
  buildGrid,
  ciphertextsHash,
  clearBatch,
  combineNodeSums,
  COST_SCALE,
  fundingRatePpm,
  mod,
  orderId,
  reconstruct,
  split,
  signMessage,
  verifyRiskShare,
  verifySignedOrder,
  verifyWithdrawRequest,
  canWithdraw,
  DOMAIN,
  INSURANCE_ACCOUNT,
  sha256Hex,
  verifyMessage,
  toB64,
  canonicalJson,
  type Receipt,
  type SignedOrder,
  type SignedWithdrawRequest,
} from "@ript/shares";
import { HttpError, loadJson, saveJson } from "@ript/runtime";
import type { Chain, ChainConfig } from "./chain.js";
import { allNodes, type NodeClient } from "./nodes.js";
import type { Oracle } from "./oracle.js";

export interface EngineConfig {
  batchMs: number;
  minOrders: number;
  rolloverMaxMs: number;
  fundingEvery: number;
  commitEvery: number;
  commitMax: number;
  /** run the liquidation check every N batches (0 = off) */
  liqEvery: number;
  maxOrdersPerAccountPerBatch: number;
  statePath: string;
}

interface PendingOrder {
  orderId: string;
  account: string;
  seq: number;
  ciphertextsHash: string;
}

interface OpenBatch {
  id: number;
  p0: bigint;
  ticks: bigint[];
  openedAt: number;
  closesAt: number;
  orders: PendingOrder[];
}

export interface BatchResult {
  batchId: number;
  status: "cleared" | "no-trade" | "expired" | "rejected";
  orderCount: number;
  p0: string;
  iStar: number;
  price: string;
  V: string;
  rB: string;
  rS: string;
  D: string[];
  S: string[];
  dust: string;
  reason?: string;
  closedAt: number;
}

interface UncommittedBatch {
  id: number;
  hash: string;
  price: string;
  volume: string;
}

interface PersistedEngine {
  nextBatchId: number;
  seq: number;
  lastAppliedBatch: number;
  backstop: { pos: string; cost: string };
  fundingId: number;
  batchesSinceFunding: number;
  fundingWindow: string[];
  uncommitted: { start: number; batches: UncommittedBatch[] };
  history: BatchResult[];
  commits: { start: number; end: number; signature: string; at: number }[];
  /** trading keys that have ever had an order in a processed batch (public: they sent orders) */
  accounts?: string[];
  batchesSinceLiq?: number;
  liquidationId?: number;
  liquidations?: Liquidation[];
}

/** Public record of a liquidation: account id and batch only. Never size or price of the position. */
export interface Liquidation {
  id: number;
  account: string;
  batchId: number;
  mark: string;
  checker: string;
  at: number;
  /** record_liquidation transaction, once confirmed */
  signature?: string;
}

export type Broadcast = (event: Record<string, unknown>) => void;

export class EngineError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const ZERO_HASH = "00".repeat(32);

export class Engine {
  private s: PersistedEngine;
  private open!: OpenBatch;
  private queue: OpenBatch[] = [];
  private draining = false;
  private committing = false;
  private lastCommitError: string | null = null;
  private timer?: NodeJS.Timeout;
  halted: string | null = null;

  constructor(
    private readonly cfg: EngineConfig,
    private readonly chain: Chain,
    private readonly chainCfg: ChainConfig,
    private readonly nodes: NodeClient[],
    private readonly oracle: Oracle,
    private readonly broadcast: Broadcast,
    private readonly log: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void },
  ) {
    const fresh: PersistedEngine = {
      nextBatchId: chainCfg.nextBatchId,
      seq: 0,
      lastAppliedBatch: chainCfg.nextBatchId - 1,
      backstop: { pos: "0", cost: "0" },
      fundingId: -1,
      batchesSinceFunding: 0,
      fundingWindow: [],
      uncommitted: { start: chainCfg.nextBatchId, batches: [] },
      history: [],
      commits: [],
    };
    this.s = loadJson<PersistedEngine>(cfg.statePath, fresh);
    // Reconcile with chain: everything below next_batch_id is committed.
    const chainNext = chainCfg.nextBatchId;
    if (this.s.nextBatchId < chainNext) this.s.nextBatchId = chainNext;
    if (this.s.uncommitted.start < chainNext) {
      this.s.uncommitted.batches = this.s.uncommitted.batches.filter((b) => b.id >= chainNext);
      this.s.uncommitted.start = chainNext;
    }
  }

  /* ------------------------------ lifecycle ------------------------------ */

  async start(): Promise<void> {
    await this.recover();
    this.openBatch();
    this.timer = setInterval(() => this.tick(), this.cfg.batchMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.persist();
  }

  /**
   * Batch ids handed out before a stop but never processed (the open batch and any queued
   * ones) expire with no fills: the nodes close them, and the commit range stays contiguous.
   * Their orders are dropped; traders see "expired" for those batch ids.
   */
  private async recover(): Promise<void> {
    const u = this.s.uncommitted;
    const lastRecorded = u.batches.length ? u.batches[u.batches.length - 1]!.id : u.start - 1;
    for (let id = lastRecorded + 1; id < this.s.nextBatchId; id++) {
      await allNodes(this.nodes, (n) => n.apply({ batchId: id, orderIds: [], iStar: -1, rB: "0", rS: "0", price: "0" }), 5);
      u.batches.push({ id, hash: ZERO_HASH, price: "0", volume: "0" });
      this.s.lastAppliedBatch = id;
      this.s.history.push({
        batchId: id, status: "expired", orderCount: 0, p0: "0", iStar: -1, price: "0", V: "0", rB: "0", rS: "0",
        D: [], S: [], dust: "0", reason: "sequencer restarted before this batch cleared", closedAt: Date.now(),
      });
      this.log.warn(`batch ${id}: expired on restart`);
    }
    this.persist();
  }

  private persist(): void {
    saveJson(this.cfg.statePath, this.s);
  }

  private openBatch(): void {
    const mark = this.oracle.mark();
    if (!mark) throw new EngineError(503, "no fresh price: cannot open a batch");
    const id = this.s.nextBatchId++;
    this.persist(); // an id is never handed out twice, even after a crash
    const now = Date.now();
    this.open = { id, p0: mark.micro, ticks: buildGrid(mark.micro), openedAt: now, closesAt: now + this.cfg.batchMs, orders: [] };
    this.broadcast({ type: "batch_open", batchId: id, p0: mark.micro.toString(), closesAt: this.open.closesAt });
  }

  private tick(): void {
    if (this.halted) return;
    const b = this.open;
    const n = b.orders.length;
    if (n > 0 && n < this.cfg.minOrders && Date.now() - b.openedAt < this.cfg.rolloverMaxMs) {
      b.closesAt = Date.now() + this.cfg.batchMs;
      this.broadcast({ type: "rollover", batchId: b.id, orderCount: n, minOrders: this.cfg.minOrders, closesAt: b.closesAt });
      return;
    }
    if (!this.oracle.mark()) {
      this.log.warn("price is stale; holding the open batch");
      return;
    }
    this.queue.push(b);
    this.openBatch();
    void this.drain();
  }

  /* ------------------------------- orders ------------------------------- */

  publicBatch(): { batchId: number; p0: string; ticks: string[]; closesAt: number; orderCount: number; minOrders: number } {
    return {
      batchId: this.open.id,
      p0: this.open.p0.toString(),
      ticks: this.open.ticks.map(String),
      closesAt: this.open.closesAt,
      orderCount: this.open.orders.length,
      minOrders: this.cfg.minOrders,
    };
  }

  async submit(o: SignedOrder): Promise<{ receipt: Receipt; signature: string }> {
    if (this.halted) throw new EngineError(503, `sequencer halted: ${this.halted}`);
    const err = verifySignedOrder(o);
    if (err) throw new EngineError(400, err);
    const env = o.envelope;
    if (env.batchId !== this.open.id) throw new EngineError(409, `batch ${env.batchId} is not open (open: ${this.open.id})`);
    const id = orderId(env);
    if (this.open.orders.some((p) => p.orderId === id)) throw new EngineError(409, "duplicate order");
    if (this.open.orders.filter((p) => p.account === env.account).length >= this.cfg.maxOrdersPerAccountPerBatch) {
      throw new EngineError(429, "too many orders from this account in this batch");
    }
    const trader = await this.chain.trader(env.account);
    if (!trader) throw new EngineError(403, "no trading account on chain: deposit first");

    // Every node must hold its share before the order is accepted.
    try {
      await Promise.all(this.nodes.map((n, j) => n.order({ envelope: env, signature: o.signature, sealed: o.sealed[j]! })));
    } catch (e) {
      throw new EngineError(502, `a node rejected the order: ${(e as Error).message}`);
    }
    if (env.batchId !== this.open.id) throw new EngineError(409, "batch closed while forwarding; resubmit to the new batch");

    const receipt: Receipt = {
      domain: DOMAIN.receipt,
      batchId: env.batchId,
      orderId: id,
      ciphertextsHash: ciphertextsHash(env),
      seq: ++this.s.seq,
      ts: Date.now(),
    };
    this.open.orders.push({ orderId: id, account: env.account, seq: receipt.seq, ciphertextsHash: receipt.ciphertextsHash });
    this.broadcast({ type: "order", batchId: env.batchId, orderCount: this.open.orders.length });
    return { receipt, signature: signMessage(this.chain.settlement.secretKey, receipt) };
  }

  /* ------------------------------ clearing ------------------------------ */

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length && !this.halted) {
        const b = this.queue[0]!;
        await this.process(b);
        this.queue.shift();
        this.persist();
        void this.maybeCommit();
      }
    } catch (e) {
      this.halted = `batch ${this.queue[0]?.id}: ${(e as Error).message}`;
      this.log.error(`HALTED ${this.halted}`);
      this.broadcast({ type: "halted", reason: this.halted });
    } finally {
      this.draining = false;
    }
  }

  private async process(b: OpenBatch): Promise<void> {
    const ordered = [...b.orders].sort((x, y) => x.seq - y.seq);
    const orderIds = ordered.map((o) => o.orderId);
    const hash = ordered.length ? sha256Hex(ordered.map((o) => o.ciphertextsHash).join("")) : ZERO_HASH;

    let result: BatchResult | null = null;
    if (orderIds.length > 0) result = await this.clear(b, orderIds);

    this.s.lastAppliedBatch = b.id;
    const known = new Set(this.s.accounts ?? []);
    for (const o of b.orders) known.add(o.account);
    this.s.accounts = [...known];
    this.s.uncommitted.batches.push({ id: b.id, hash, price: result?.status === "cleared" ? result.price : "0", volume: result?.status === "cleared" ? result.V : "0" });
    if (result) {
      this.s.history.push(result);
      if (this.s.history.length > 200) this.s.history.splice(0, this.s.history.length - 200);
      this.broadcast({ type: "batch_result", ...result });
    }
    await this.maybeFunding();
    await this.maybeLiquidations(b.id);
  }

  private async noFill(b: OpenBatch, orderIds: string[]): Promise<void> {
    await allNodes(this.nodes, (n) => n.apply({ batchId: b.id, orderIds, iStar: -1, rB: "0", rS: "0", price: "0" }), 5);
  }

  private async clear(b: OpenBatch, orderIds: string[]): Promise<BatchResult> {
    const base = {
      batchId: b.id,
      orderCount: orderIds.length,
      p0: b.p0.toString(),
      iStar: -1,
      price: "0",
      V: "0",
      rB: "0",
      rS: "0",
      D: [] as string[],
      S: [] as string[],
      dust: "0",
      closedAt: Date.now(),
    };

    if (orderIds.length < this.cfg.minOrders) {
      await this.noFill(b, orderIds);
      return { ...base, status: "expired", reason: `fewer than ${this.cfg.minOrders} orders after ${this.cfg.rolloverMaxMs} ms` };
    }

    let sums: { D: string[]; S: string[] }[];
    try {
      sums = await allNodes(this.nodes, (n) => n.sum({ batchId: b.id, orderIds }));
    } catch (e) {
      // e.g. a node lost an order: expire the whole batch, never re-sum over a subset.
      this.log.warn(`batch ${b.id}: sum failed (${(e as Error).message}); expiring`);
      await this.noFill(b, orderIds);
      return { ...base, status: "expired", reason: "a node could not sum this batch" };
    }

    let totals: { D: bigint[]; S: bigint[] };
    try {
      totals = combineNodeSums(sums.map((s) => ({ D: s.D.map(BigInt), S: s.S.map(BigInt) })));
    } catch (e) {
      await this.noFill(b, orderIds);
      return { ...base, status: "rejected", reason: (e as Error).message };
    }

    const r = clearBatch(totals.D, totals.S, b.ticks, orderIds.length, this.cfg.minOrders);
    if (r.status !== "cleared") throw new Error("unreachable: batch had enough orders");
    const pub = { ...base, D: r.D.map(String), S: r.S.map(String) };
    if (r.iStar < 0) {
      await this.noFill(b, orderIds);
      return { ...pub, status: "no-trade" };
    }

    await allNodes(
      this.nodes,
      (n) => n.apply({ batchId: b.id, orderIds, iStar: r.iStar, rB: r.rB.toString(), rS: r.rS.toString(), price: r.price.toString() }),
      5,
    );

    // Rounding dust goes to the public backstop account so positions net to zero.
    const bp = BigInt(this.s.backstop.pos) - r.dust;
    const bc = BigInt(this.s.backstop.cost) - r.dust * r.price * COST_SCALE;
    this.s.backstop = { pos: bp.toString(), cost: bc.toString() };
    if (r.dust !== 0n) this.log.info(`batch ${b.id}: dust ${r.dust} (lots×SCALE) to backstop`);
    this.s.fundingWindow.push(r.price.toString());

    return {
      ...pub,
      status: "cleared",
      iStar: r.iStar,
      price: r.price.toString(),
      V: r.V.toString(),
      rB: r.rB.toString(),
      rS: r.rS.toString(),
      dust: r.dust.toString(),
    };
  }

  /* ------------------------------- funding ------------------------------- */

  private async maybeFunding(): Promise<void> {
    this.s.batchesSinceFunding++;
    if (this.s.batchesSinceFunding < this.cfg.fundingEvery) return;
    this.s.batchesSinceFunding = 0;
    const window = this.s.fundingWindow.map(BigInt);
    this.s.fundingWindow = [];
    const oracle = this.oracle.oracle();
    if (!window.length || !oracle) return;
    const avg = window.reduce((a, x) => a + x, 0n) / BigInt(window.length);
    const f = fundingRatePpm(avg, oracle.micro);
    if (f === 0n) return;
    const mark = this.oracle.mark()!.micro;
    const fundingId = ++this.s.fundingId;
    await allNodes(this.nodes, (n) => n.funding({ fundingId, fundingPpm: f.toString(), mark: mark.toString() }), 5);
    const bc = BigInt(this.s.backstop.cost) + BigInt(this.s.backstop.pos) * f * mark;
    this.s.backstop.cost = bc.toString();
    this.broadcast({ type: "funding", fundingId, fundingPpm: f.toString(), mark: mark.toString(), avgClearing: avg.toString(), oracle: oracle.micro.toString() });
  }

  /* ----------------------------- liquidations ----------------------------- */

  /**
   * Fallback until the Arcium MPC check (labelled in the UI): nodes b and c seal their
   * shares to node a; node a reconstructs and returns one signed bit per account. The
   * sequencer only relays ciphertexts and learns the bits. On "yes", every node moves the
   * position to the insurance account at the public mark (linear on shares).
   */
  private async maybeLiquidations(batchId: number): Promise<void> {
    if (!this.cfg.liqEvery) return;
    this.s.batchesSinceLiq = (this.s.batchesSinceLiq ?? 0) + 1;
    if (this.s.batchesSinceLiq < this.cfg.liqEvery) return;
    this.s.batchesSinceLiq = 0;
    const accounts = (this.s.accounts ?? []).filter((a) => a !== INSURANCE_ACCOUNT);
    const mark = this.oracle.mark();
    if (!accounts.length || !mark) return;

    let yes: string[];
    let checker: string;
    try {
      ({ yes, checker } = await this.checkLiquidations(accounts, mark.micro));
    } catch (e) {
      // A failed check changes no state; the next round retries.
      this.log.warn(`liquidation check after batch ${batchId} failed: ${(e as Error).message}`);
      return;
    }
    for (const account of yes) {
      const id = (this.s.liquidationId ?? -1) + 1;
      // Must reach all 3 nodes (idempotent by id); failure halts like any node update.
      const masks = split(0n); // random, sums to 0: the account's flat position is still noise on each node
      await allNodes(this.nodes, (n) => n.liquidate({ liquidationId: id, account, mark: mark.micro.toString(), zeroMask: masks[this.nodes.indexOf(n)]!.toString() }), 5);
      this.s.liquidationId = id;
      const rec: Liquidation = { id, account, batchId, mark: mark.micro.toString(), checker, at: Date.now() };
      (this.s.liquidations ??= []).push(rec);
      if (this.s.liquidations.length > 200) this.s.liquidations.shift();
      this.persist();
      this.log.info(`liquidated ${account} after batch ${batchId}`);
      this.broadcast({ type: "liquidation", ...rec });
      void this.recordOnChain(rec);
    }
  }

  private async checkLiquidations(accounts: string[], mark: bigint): Promise<{ yes: string[]; checker: string }> {
    const checkId = sha256Hex(`${this.s.lastAppliedBatch}:${Date.now()}:${Math.random()}`);
    const [a, ...others] = this.nodes;
    const sealed = await Promise.all(others.map((n) => n.liqShares({ checkId, accounts })));
    const collateral = await Promise.all(accounts.map(async (account) => ({ account, collateral: ((await this.chain.trader(account))?.collateral ?? 0n).toString() })));
    const signed = await a!.liqCheck({ checkId, mark: mark.toString(), accounts: collateral, sealed: sealed.map((x) => ({ node: x.node, box: x.box })) });
    const r = signed.result;
    if (r?.domain !== DOMAIN.liqResult || r.checkId !== checkId || r.mark !== mark.toString()) throw new Error("liquidation result for another check");
    if (!verifyMessage(this.chainCfg.nodeSignKeys[0]!.toBytes(), r, signed.signature)) throw new Error("bad signature on liquidation result");
    if (r.results.length !== accounts.length || r.results.some((x, i) => x.account !== accounts[i])) throw new Error("liquidation result does not match accounts");
    return { yes: r.results.filter((x) => x.liquidate).map((x) => x.account), checker: r.checker };
  }

  /** record_liquidation on chain (account id + batch id only). Retries; never blocks clearing. */
  private async recordOnChain(rec: Liquidation): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        rec.signature = await this.chain.recordLiquidation(rec.account, rec.batchId);
        this.persist();
        this.broadcast({ type: "liquidation_recorded", id: rec.id, account: rec.account, batchId: rec.batchId, signature: rec.signature });
        return;
      } catch (e) {
        const msg = (e as Error).message;
        if (/already in use/.test(msg)) return;
        this.log.warn(`record_liquidation ${rec.account}@${rec.batchId} failed: ${msg}`);
        await new Promise((r) => setTimeout(r, 1_000 * 2 ** attempt));
      }
    }
  }

  liquidations(limit: number): Liquidation[] {
    return (this.s.liquidations ?? []).slice(-limit).reverse();
  }

  /* ------------------------------- commits ------------------------------- */

  private async maybeCommit(): Promise<void> {
    const u = this.s.uncommitted;
    const n = u.batches.length;
    if (this.committing || n === 0) return;
    const active = u.batches.some((b) => b.hash !== ZERO_HASH);
    if (!((n >= this.cfg.commitEvery && active) || n >= this.cfg.commitMax)) return;

    this.committing = true;
    const range = u.batches.slice(0, Math.min(n, this.cfg.commitMax));
    const start = u.start;
    const end = start + range.length - 1;
    try {
      if (range[0]!.id !== start || range[range.length - 1]!.id !== end) throw new Error("uncommitted batches are not contiguous");
      const root = createHash("sha256");
      for (const b of range) root.update(Buffer.from(b.hash, "hex"));
      const lastPrice = [...range].reverse().find((b) => b.price !== "0")?.price ?? "0";
      const volume = range.reduce((a, b) => a + BigInt(b.volume), 0n);
      const sig = await this.chain.commitBatch(start, end, root.digest(), BigInt(lastPrice), volume);
      u.batches.splice(0, range.length);
      u.start = end + 1;
      this.s.commits.push({ start, end, signature: sig, at: Date.now() });
      if (this.s.commits.length > 50) this.s.commits.shift();
      this.persist();
      this.broadcast({ type: "commit", start, end, signature: sig });
      this.log.info(`committed batches ${start}..${end}: ${sig}`);
    } catch (e) {
      this.lastCommitError = (e as Error).message;
      this.log.warn(`commit ${start}..${end} failed, will retry: ${this.lastCommitError}`);
      await this.resyncCommits();
    } finally {
      this.committing = false;
    }
  }

  /**
   * A commit can land on chain even when its confirmation is lost (RPC timeout). The chain
   * then expects a later start, so retrying the old range fails forever. Re-read the chain's
   * next batch id and drop anything it has already committed.
   */
  private async resyncCommits(): Promise<void> {
    try {
      const chainNext = (await this.chain.config()).nextBatchId;
      const u = this.s.uncommitted;
      if (chainNext > u.start) {
        u.batches = u.batches.filter((b) => b.id >= chainNext);
        this.log.warn(`commits resynced with chain: ${u.start}..${chainNext - 1} were already on chain`);
        u.start = chainNext;
        this.lastCommitError = null;
        this.persist();
      }
    } catch (e) {
      this.log.warn(`commit resync failed: ${(e as Error).message}`);
    }
  }

  /* ------------------------------ withdrawals ------------------------------ */

  /**
   * Temporary fallback (labelled in the UI): the sequencer reconstructs the account's
   * position from 3 node-signed shares to check margin. Phase 6 moves this check to Arcium.
   */
  async withdraw(r: SignedWithdrawRequest): Promise<{ signature: string; amount: string; nonce: string; settlementAuthority: string }> {
    if (this.halted) throw new EngineError(503, `sequencer halted: ${this.halted}`);
    const err = verifyWithdrawRequest(r);
    if (err) throw new EngineError(400, err);
    const { account } = r.request;
    const amount = BigInt(r.request.amount);
    const nonce = BigInt(r.request.nonce);

    const trader = await this.chain.trader(account, 0);
    if (!trader) throw new EngineError(404, "no trading account on chain");
    if (trader.withdrawNonce !== nonce) throw new EngineError(409, `nonce must be ${trader.withdrawNonce}`);
    const pending = [this.open, ...this.queue].some((b) => b.orders.some((o) => o.account === account));
    if (pending || this.draining) throw new EngineError(409, "orders are still settling; retry in a moment");

    const mark = this.oracle.mark();
    if (!mark) throw new EngineError(503, "no fresh price");
    const requestId = sha256Hex(canonicalJson(r.request));
    const shares = await allNodes(this.nodes, (n) => n.riskShares({ account, purpose: "withdraw", requestId }));
    shares.forEach((s, j) => {
      const e = verifyRiskShare(s, this.chainCfg.nodeSignKeys[j]!.toBytes(), this.nodes[j]!.id, requestId);
      if (e) throw new EngineError(502, `node ${this.nodes[j]!.id}: ${e}`);
      if (s.share.account !== account) throw new EngineError(502, "risk share for another account");
    });
    if (new Set(shares.map((s) => s.share.lastBatch)).size !== 1) throw new EngineError(409, "nodes are not in sync; retry");

    const pos = reconstruct(shares.map((s) => mod(BigInt(s.share.pos))));
    const cost = reconstruct(shares.map((s) => mod(BigInt(s.share.cost))));
    if (!canWithdraw(pos, cost, mark.micro, trader.collateral, amount)) {
      throw new EngineError(422, "withdrawal would leave the account below initial margin");
    }
    const signature = this.chain.signWithdrawal(account, amount, nonce);
    return { signature: toB64(signature), amount: amount.toString(), nonce: nonce.toString(), settlementAuthority: this.chain.settlement.publicKey.toBase58() };
  }

  /* -------------------------------- status -------------------------------- */

  history(limit: number): BatchResult[] {
    return this.s.history.slice(-limit).reverse();
  }

  status(): Record<string, unknown> {
    return {
      openBatch: this.open.id,
      queue: this.queue.length,
      lastAppliedBatch: this.s.lastAppliedBatch,
      backstop: this.s.backstop,
      fundingId: this.s.fundingId,
      liquidations: { checker: this.cfg.liqEvery ? "node-a (fallback)" : "off", every: this.cfg.liqEvery, count: this.s.liquidations?.length ?? 0 },
      uncommitted: { start: this.s.uncommitted.start, count: this.s.uncommitted.batches.length, lastError: this.lastCommitError },
      lastCommit: this.s.commits[this.s.commits.length - 1] ?? null,
      halted: this.halted,
    };
  }
}

export { HttpError };
