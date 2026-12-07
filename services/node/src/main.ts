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
  openOrderShare,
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
