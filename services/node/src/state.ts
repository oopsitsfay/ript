/**
 * A node's state: its share of every pending order and of every account's position.
 * Nothing here is meaningful on its own: every value is one of three additive shares.
 * Persisted as JSON (bigints as decimal strings) after every state change.
 */

import {
  add,
  applyFill,
  applyFunding,
  COST_SCALE,
  mod,
  mul,
  sub,
  K,
  nodeFill,
  nodeSum,
  type OrderShare,
  type PositionShare,
} from "@ript/shares";

export interface StoredOrder {
  account: string;
  D: string[];
  S: string[];
}

export interface StoredBatch {
  orders: Record<string, StoredOrder>;
  /** order ids this batch was summed over (fixed once summed) */
  summedSet?: string[];
  applied: boolean;
}

export interface PersistedState {
  node: "a" | "b" | "c";
  positions: Record<string, { pos: string; cost: string }>;
  batches: Record<string, StoredBatch>;
  lastBatch: number;
  lastFundingId: number;
  /** highest liquidation applied (idempotency) */
  lastLiquidationId?: number;
}

export const emptyState = (node: "a" | "b" | "c"): PersistedState => ({
  node,
  positions: {},
  batches: {},
  lastBatch: -1,
  lastFundingId: -1,
});

/** Keep this many applied batches around for the node view, then prune. */
const KEEP_APPLIED_BATCHES = 20;

export class ConflictError extends Error {
  constructor(
    message: string,
    readonly detail?: unknown,
  ) {
    super(message);
  }
}

const toShare = (o: StoredOrder): OrderShare => ({ D: o.D.map(BigInt), S: o.S.map(BigInt) });
const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export class NodeState {
  constructor(readonly s: PersistedState) {}

  position(account: string): PositionShare {
    const p = this.s.positions[account];
    return p ? { pos: BigInt(p.pos), cost: BigInt(p.cost) } : { pos: 0n, cost: 0n };
  }

  private setPosition(account: string, p: PositionShare): void {
    this.s.positions[account] = { pos: p.pos.toString(), cost: p.cost.toString() };
  }

  /** Store this node's share of an order. Rejected once its batch has been summed. */
  addOrder(batchId: number, orderId: string, account: string, share: OrderShare): void {
    if (share.D.length !== K || share.S.length !== K) throw new ConflictError("share vectors must have K entries");
    const b = (this.s.batches[batchId] ??= { orders: {}, applied: false });
    if (b.summedSet || b.applied) throw new ConflictError(`batch ${batchId} is already closed on this node`);
    if (b.orders[orderId]) return; // idempotent
    b.orders[orderId] = { account, D: share.D.map(String), S: share.S.map(String) };
  }

  /** Sum this node's shares over exactly `orderIds`. Fixes the batch's order set. */
  sum(batchId: number, orderIds: string[]): { D: string[]; S: string[] } {
    const b = this.s.batches[batchId] ?? { orders: {}, applied: false };
    const missing = orderIds.filter((id) => !b.orders[id]);
    if (missing.length) throw new ConflictError("missing orders", { missing });
    if (b.summedSet && !sameSet(b.summedSet, orderIds)) throw new ConflictError(`batch ${batchId} was already summed over a different set`);
    if (b.applied) throw new ConflictError(`batch ${batchId} is already applied`);
    b.summedSet = [...orderIds];
    this.s.batches[batchId] = b;
    const sums = nodeSum(orderIds.map((id) => toShare(b.orders[id]!)));
    return { D: sums.D.map(String), S: sums.S.map(String) };
  }

  /**
   * Apply public clearing results to this node's position shares. Idempotent.
   * iStar = −1 means no trade (or an expired / rejected batch): nothing fills.
   */
  apply(batchId: number, orderIds: string[], iStar: number, rB: bigint, rS: bigint, price: bigint): { applied: boolean } {
    const b = this.s.batches[batchId] ?? { orders: {}, applied: false };
    if (b.applied) return { applied: false };
    if (iStar >= 0) {
      if (!b.summedSet || !sameSet(b.summedSet, orderIds)) throw new ConflictError(`batch ${batchId} must be summed over this set before applying`);
      for (const id of orderIds) {
        const o = b.orders[id]!;
        const fill = nodeFill(toShare(o), iStar, rB, rS);
        this.setPosition(o.account, applyFill(this.position(o.account), fill, price));
      }
    }
    b.applied = true;
    this.s.batches[batchId] = b;
    this.s.lastBatch = Math.max(this.s.lastBatch, batchId);
    this.prune();
    return { applied: true };
  }

  /** Apply a public funding rate to every account. Idempotent by fundingId. */
  funding(fundingId: number, fundingPpm: bigint, mark: bigint): { applied: boolean } {
    if (fundingId <= this.s.lastFundingId) return { applied: false };
    for (const account of Object.keys(this.s.positions)) {
      this.setPosition(account, applyFunding(this.position(account), fundingPpm, mark));
    }
    this.s.lastFundingId = fundingId;
    return { applied: true };
  }

  /**
   * Liquidation: the insurance account takes over the position at the public mark.
   * Linear in the shares, so no node learns anything:
   *   account:   pos → zeroMask (masks of the 3 nodes sum to 0), cost → cost − pos·mark·CS
   *   insurance: pos += pos, cost += pos·mark·CS
   */
  liquidate(liquidationId: number, account: string, insurance: string, mark: bigint, zeroMask: bigint): { applied: boolean } {
    if (liquidationId <= (this.s.lastLiquidationId ?? -1)) return { applied: false };
    const p = this.position(account);
    const value = mul(p.pos, mod(mark * COST_SCALE));
    const ins = this.position(insurance);
    this.setPosition(insurance, { pos: add(ins.pos, p.pos), cost: add(ins.cost, value) });
    this.setPosition(account, { pos: mod(zeroMask), cost: sub(p.cost, value) });
    this.s.lastLiquidationId = liquidationId;
    return { applied: true };
  }

  private prune(): void {
    const applied = Object.keys(this.s.batches)
      .map(Number)
      .filter((id) => this.s.batches[id]!.applied)
      .sort((x, y) => x - y);
    for (const id of applied.slice(0, Math.max(0, applied.length - KEEP_APPLIED_BATCHES))) delete this.s.batches[id];
  }

  /** What this node can see: raw shares. Should look like random noise. */
  view(limit = 8): {
    node: string;
    lastBatch: number;
    accounts: number;
    recentOrders: { batchId: number; account: string; D: string[]; S: string[] }[];
    positions: { account: string; pos: string; cost: string }[];
  } {
    const hex = (v: string) => BigInt(v).toString(16).padStart(32, "0");
    const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
    const recent: { batchId: number; account: string; D: string[]; S: string[] }[] = [];
    const ids = Object.keys(this.s.batches).map(Number).sort((x, y) => y - x);
    for (const id of ids) {
      for (const o of Object.values(this.s.batches[id]!.orders)) {
        if (recent.length >= limit) break;
        recent.push({ batchId: id, account: short(o.account), D: o.D.slice(18, 23).map(hex), S: o.S.slice(18, 23).map(hex) });
      }
    }
    return {
      node: this.s.node,
      lastBatch: this.s.lastBatch,
      accounts: Object.keys(this.s.positions).length,
      recentOrders: recent,
      positions: Object.entries(this.s.positions)
        .slice(0, limit)
        .map(([a, p]) => ({ account: short(a), pos: hex(p.pos), cost: hex(p.cost) })),
    };
  }
}
