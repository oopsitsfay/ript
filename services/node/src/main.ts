/**
 * Ript share node. Run 3×: NODE_ID=a|b|c.
 *
 * Holds one X25519 key (to open its share of each order) and one ed25519 key (to sign
 * risk shares). Never sees a plaintext order, position or PnL: only its random share.
 *
 *   POST /orders                 an account-signed order + this node's sealed share
 *   POST /control/sum            (sequencer-signed) sum shares over a batch's order set
 *   POST /control/apply          (sequencer-signed) apply public clearing results
 *   POST /control/funding        (sequencer-signed) apply a public funding rate
 *   POST /control/risk-shares    (sequencer-signed) node-signed position share for a risk check
 *   POST /control/liq-shares     (sequencer-signed, nodes b, c) shares of several accounts, sealed to node a
 *   POST /control/liq-check      (sequencer-signed, node a; LIQ_FALLBACK=0 turns off) liquidate yes/no per account
 *   POST /control/liquidate      (sequencer-signed) insurance account takes over a position at mark
 *   POST /account                (account-signed) this node's share, encrypted to the trader
 *   GET  /view                   raw shares: what this node sees (noise)
 *   GET  /health
 */

import Fastify, { type FastifyReply } from "fastify";
import cors from "@fastify/cors";
import { PublicKey } from "@solana/web3.js";
import {
  canonicalJson,
  DOMAIN,
  INSURANCE_ACCOUNT,
  isLiquidatable,
  open,
  openOrderShare,
  reconstructPosition,
  signMessage,
  verifyMessage,
  orderId,
  seal,
  signRiskShare,
  verifyAccountRequest,
  verifyControl,
  verifyNodeOrder,
  fromB64,
  type AccountShares,
  type ApplyBody,
  type ControlAction,
  type FundingBody,
  type LiqBundle,
  type LiqCheckBody,
  type LiqResult,
  type LiqSharesBody,
  type LiquidateBody,
  type SignedLiqBundle,
  type SignedLiqResult,
  type NodeOrder,
  type RiskSharesBody,
  type SignedAccountRequest,
  type SignedControl,
  type SumBody,
} from "@ript/shares";
import { configPda, getReadonlyProgram } from "@ript/vault-client";
import { cluster, connection, DATA_DIR, loadJson, NODE_IDS, nodeKeys, readDeployment, saveJson, type NodeId } from "@ript/runtime";
import { join } from "node:path";
import { ConflictError, emptyState, NodeState, type PersistedState } from "./state.js";

const NODE_ID = (process.env.NODE_ID ?? "") as NodeId;
if (!NODE_IDS.includes(NODE_ID)) throw new Error("NODE_ID must be a, b or c");
const NODE_INDEX = NODE_IDS.indexOf(NODE_ID);
const PORT = Number(process.env.PORT ?? 7001 + NODE_INDEX);
const HOST = process.env.HOST ?? "0.0.0.0";
const STATE_PATH = join(DATA_DIR, `node-${NODE_ID}`, "state.json");
/** Fallback until Arcium MPC is wired in: node a reconstructs positions to answer liquidation checks. */
const LIQ_FALLBACK = process.env.LIQ_FALLBACK !== "0";
const CHECKER: NodeId = "a";

async function main(): Promise<void> {
  const keys = nodeKeys(NODE_ID);
  const deployment = readDeployment();
  if (!deployment) throw new Error(`no deployments/${cluster()}.json: run \`pnpm chain:setup\` first`);

  // Trust the chain, not files: the settlement authority and this node's registered keys.
  const program = getReadonlyProgram(connection());
  const cfg = await program.account.config.fetch(configPda());
  const settlementKey = cfg.settlementAuthority.toBytes();
  if (!cfg.nodeSignKeys[NODE_INDEX]!.equals(new PublicKey(keys.sign.publicKey))) {
    throw new Error(`keys/node-${NODE_ID}.json sign key is not the one registered on chain for node ${NODE_ID}`);
  }
  if (Buffer.compare(Buffer.from(cfg.nodeBoxKeys[NODE_INDEX]!), Buffer.from(keys.box.publicKey)) !== 0) {
    throw new Error(`keys/node-${NODE_ID}.json box key is not the one registered on chain for node ${NODE_ID}`);
  }

  const state = new NodeState(loadJson<PersistedState>(STATE_PATH, emptyState(NODE_ID)));
  const persist = () => saveJson(STATE_PATH, state.s);

  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" }, bodyLimit: 1 << 20 });
  await app.register(cors, { origin: true });

  const fail = (reply: FastifyReply, status: number, error: string, detail?: unknown) =>
    reply.code(status).send({ error, ...(detail ? { detail } : {}) });

  /** Verify a sequencer-signed control call for this node and action. */
  const control = <T>(body: unknown, action: ControlAction): T => {
    const c = body as SignedControl<T>;
    const err = verifyControl(c as SignedControl, settlementKey, NODE_ID, action);
    if (err) throw Object.assign(new Error(err), { statusCode: 401 });
    return c.control.body;
  };

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof ConflictError) return fail(reply, 409, err.message, (err as ConflictError).detail);
    const status = err.statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return fail(reply, status, err.message);
  });

  app.get("/health", async () => ({ ok: true, node: NODE_ID, lastBatch: state.s.lastBatch }));

  app.post("/orders", async (req, reply) => {
    const o = req.body as NodeOrder;
    const err = verifyNodeOrder(o, NODE_INDEX);
    if (err) return fail(reply, 400, err);
    let share;
    try {
      share = openOrderShare(keys.box.secretKey, o.sealed);
    } catch (e) {
      return fail(reply, 400, (e as Error).message);
    }
    const id = orderId(o.envelope);
    state.addOrder(o.envelope.batchId, id, o.envelope.account, share);
    return { ok: true, orderId: id };
  });

  app.post("/control/sum", async (req) => {
    const b = control<SumBody>(req.body, "sum");
    const sums = state.sum(b.batchId, b.orderIds);
    persist();
    return sums;
  });

  app.post("/control/apply", async (req) => {
    const b = control<ApplyBody>(req.body, "apply");
    const r = state.apply(b.batchId, b.orderIds, b.iStar, BigInt(b.rB), BigInt(b.rS), BigInt(b.price));
    persist();
    return { ok: true, ...r, lastBatch: state.s.lastBatch };
  });

  app.post("/control/funding", async (req) => {
    const b = control<FundingBody>(req.body, "funding");
    const r = state.funding(b.fundingId, BigInt(b.fundingPpm), BigInt(b.mark));
    persist();
    return { ok: true, ...r };
  });

  app.post("/control/risk-shares", async (req) => {
    const b = control<RiskSharesBody>(req.body, "risk-shares");
    const p = state.position(b.account);
    return signRiskShare(keys.sign.secretKey, {
      domain: DOMAIN.riskShare,
      node: NODE_ID,
      account: b.account,
      purpose: b.purpose,
      requestId: b.requestId,
      pos: p.pos.toString(),
      cost: p.cost.toString(),
      lastBatch: state.s.lastBatch,
      ts: Date.now(),
    });
  });

  /* ---------------- liquidations ---------------- */

  app.post("/control/liq-shares", async (req, reply) => {
    const b = control<LiqSharesBody>(req.body, "liq-shares");
    if (NODE_ID === CHECKER) return fail(reply, 400, "the checker does not seal shares to itself");
    const bundle: LiqBundle = {
      domain: DOMAIN.liqBundle,
      node: NODE_ID,
      checkId: b.checkId,
      lastBatch: state.s.lastBatch,
      shares: b.accounts.map((account) => {
        const p = state.position(account);
        return { account, pos: p.pos.toString(), cost: p.cost.toString() };
      }),
    };
    const signed: SignedLiqBundle = { bundle, signature: signMessage(keys.sign.secretKey, bundle) };
    // Sealed to the checker's box key from chain: the sequencer relays it but cannot read it.
    const checkerBox = Uint8Array.from(cfg.nodeBoxKeys[NODE_IDS.indexOf(CHECKER)]!);
    return { node: NODE_ID, box: seal(checkerBox, new TextEncoder().encode(canonicalJson(signed))) };
  });

  app.post("/control/liq-check", async (req, reply) => {
    const b = control<LiqCheckBody>(req.body, "liq-check");
    if (NODE_ID !== CHECKER || !LIQ_FALLBACK) return fail(reply, 400, "liquidation check not enabled on this node");
    const bundles = new Map<string, LiqBundle>();
    for (const sealed of b.sealed) {
      let signed: SignedLiqBundle;
      try {
        signed = JSON.parse(new TextDecoder().decode(open(keys.box.secretKey, sealed.box))) as SignedLiqBundle;
      } catch (e) {
        return fail(reply, 400, `bundle from ${sealed.node}: ${(e as Error).message}`);
      }
      const bn = signed.bundle;
      const signKey = cfg.nodeSignKeys[NODE_IDS.indexOf(sealed.node)]!.toBytes();
      if (bn?.domain !== DOMAIN.liqBundle || bn.node !== sealed.node || bn.checkId !== b.checkId) {
        return fail(reply, 400, `bundle from ${sealed.node} is for another check`);
      }
      if (!verifyMessage(signKey, bn, signed.signature)) return fail(reply, 401, `bad signature on bundle from ${sealed.node}`);
      if (bn.lastBatch !== state.s.lastBatch) {
        return fail(reply, 409, `node ${sealed.node} is at batch ${bn.lastBatch}, node a at ${state.s.lastBatch}`);
      }
      bundles.set(sealed.node, bn);
    }
    if (bundles.size !== 2) return fail(reply, 400, "need bundles from nodes b and c");
    const mark = BigInt(b.mark);
    const results = b.accounts.map(({ account, collateral }) => {
      const shares = [state.position(account)];
      for (const bn of bundles.values()) {
        const s = bn.shares.find((x) => x.account === account);
        if (!s) throw Object.assign(new Error(`bundle missing ${account}`), { statusCode: 400 });
        shares.push({ pos: BigInt(s.pos), cost: BigInt(s.cost) });
      }
      const { pos, cost } = reconstructPosition(shares);
      // Only the bit leaves this function. Positions are not logged or stored.
      return { account, liquidate: isLiquidatable(pos, cost, mark, BigInt(collateral)) };
    });
    const result: LiqResult = {
      domain: DOMAIN.liqResult,
      checker: `node-${NODE_ID} (fallback)`,
      checkId: b.checkId,
      mark: b.mark,
      lastBatch: state.s.lastBatch,
      results,
    };
    const signed: SignedLiqResult = { result, signature: signMessage(keys.sign.secretKey, result) };
    return signed;
  });

  app.post("/control/liquidate", async (req) => {
    const b = control<LiquidateBody>(req.body, "liquidate");
    const r = state.liquidate(b.liquidationId, b.account, INSURANCE_ACCOUNT, BigInt(b.mark), BigInt(b.zeroMask));
    persist();
    return { ok: true, ...r };
  });

  app.post("/account", async (req, reply) => {
    const r = req.body as SignedAccountRequest;
    const err = verifyAccountRequest(r, NODE_ID);
    if (err) return fail(reply, 401, err);
    const p = state.position(r.request.account);
    const body: AccountShares = {
      account: r.request.account,
      node: NODE_ID,
      pos: p.pos.toString(),
      cost: p.cost.toString(),
      lastBatch: state.s.lastBatch,
      ts: Date.now(),
    };
    // Encrypted to the trader's reply key: a relay (the sequencer) cannot read it.
    return seal(fromB64(r.request.replyKey), new TextEncoder().encode(canonicalJson(body)));
  });

  app.get("/view", async () => state.view());

  await app.listen({ port: PORT, host: HOST });
  app.log.info(`node ${NODE_ID} on ${cluster()} listening on ${HOST}:${PORT}; settlement authority ${cfg.settlementAuthority.toBase58()}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
