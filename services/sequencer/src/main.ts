/**
 * Ript sequencer. Sees only ciphertexts, order ids, account ids and public aggregates.
 *
 *   GET  /batch               the open batch: id, P0, tick grid, close time
 *   POST /order               account-signed order with 3 sealed shares → signed receipt
 *   POST /withdraw            account-signed withdrawal → settlement signature (margin-checked)
 *   POST /shares/:node        relay an account request to a node (reply is sealed to the trader)
 *   GET  /node-view/:node     what a node sees (noise)
 *   GET  /batches?limit=      recent public batch results
 *   GET  /marks?since=        mark price every 2 s, last 2 hours (for charts)
 *   GET  /liquidations        liquidated account ids and batch ids (never sizes or prices)
 *   GET  /state               engine + oracle status
 *   GET  /config              chain config the client needs (node box keys, program, mint)
 *   POST /faucet              (FAUCET=1) devnet test USDC + a little SOL for a wallet
 *   POST /admin/price         (ADMIN_TOKEN) override the mark price, for demos
 *   WS   /ws                  live public events
 */

import Fastify, { type FastifyReply } from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import type { WebSocket } from "ws";
import { join } from "node:path";
import { toB64, usdToMicro, type SignedAccountRequest, type SignedOrder, type SignedWithdrawRequest } from "@ript/shares";
import { adminKeypair, cluster, connection, DATA_DIR, NODE_IDS, readDeployment, settlementKeypair, type NodeId } from "@ript/runtime";
import { PROGRAM_ID } from "@ript/vault-client";
import { Chain } from "./chain.js";
import { Engine, EngineError } from "./engine.js";
import { NodeClient } from "./nodes.js";
import { Oracle } from "./oracle.js";
import { Faucet } from "./faucet.js";

const env = (k: string, d: string): string => process.env[k] ?? d;
const num = (k: string, d: number): number => Number(env(k, String(d)));

const PORT = num("PORT", 8080);
const HOST = env("HOST", "0.0.0.0");
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";

async function main(): Promise<void> {
  const deployment = readDeployment();
  if (!deployment) throw new Error(`no deployments/${cluster()}.json: run \`pnpm chain:setup\` first`);

  const settlement = settlementKeypair();
  const conn = connection();
  const chain = new Chain(conn, settlement);
  const chainCfg = await chain.config();
  if (!chainCfg.settlementAuthority.equals(settlement.publicKey)) {
    throw new Error("keys/settlement.json is not the settlement authority registered on chain");
  }

  const nodeUrls = env("NODE_URLS", "http://127.0.0.1:7001,http://127.0.0.1:7002,http://127.0.0.1:7003").split(",");
  if (nodeUrls.length !== 3) throw new Error("NODE_URLS must list 3 urls (a,b,c)");
  const nodes = NODE_IDS.map((id, j) => new NodeClient(id, nodeUrls[j]!.trim(), settlement.secretKey));

  const source = env("ORACLE_SOURCE", cluster() === "devnet" ? "pyth" : "fixed") as "pyth" | "fixed";
  const oracle = new Oracle(conn, source, usdToMicro(Number(env("FIXED_PRICE_USD", "150"))), num("PYTH_MAX_AGE_SEC", 120));
  await oracle.start();

  const app = Fastify({ logger: { level: env("LOG_LEVEL", "info") }, bodyLimit: 1 << 20 });
  await app.register(cors, { origin: true });
  await app.register(websocket);

  const sockets = new Set<WebSocket>();
  const broadcast = (event: Record<string, unknown>) => {
    const msg = JSON.stringify({ ...event, ts: Date.now() });
    for (const s of sockets) if (s.readyState === 1) s.send(msg);
  };

  const batchMs = num("BATCH_MS", 1000);
  const engine = new Engine(
    {
      batchMs,
      minOrders: num("MIN_ORDERS", 3),
      rolloverMaxMs: num("ROLLOVER_MAX_MS", 30_000),
      fundingEvery: num("FUNDING_EVERY", 10),
      commitEvery: num("COMMIT_EVERY", 10),
      commitMax: num("COMMIT_MAX", 900),
      liqEvery: num("LIQ_EVERY", 5),
      maxOrdersPerAccountPerBatch: num("MAX_ORDERS_PER_ACCOUNT", 4),
      statePath: join(DATA_DIR, "sequencer", "state.json"),
    },
    chain,
    chainCfg,
    nodes,
    oracle,
    broadcast,
    { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m), error: (m) => app.log.error(m) },
  );

  const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error });
  app.setErrorHandler((err: Error & { statusCode?: number; status?: number }, _req, reply) => {
    const status = err instanceof EngineError ? err.status : (err.status ?? err.statusCode ?? 500);
    if (status >= 500) app.log.error(err);
    return fail(reply, status, err.message);
  });

  const nodeParam = (n: string): NodeClient => {
    const j = NODE_IDS.indexOf(n as NodeId);
    if (j < 0) throw new EngineError(404, "unknown node");
    return nodes[j]!;
  };

  app.get("/health", async () => ({ ok: !engine.halted, cluster: cluster() }));

  app.get("/config", async () => ({
    cluster: cluster(),
    programId: PROGRAM_ID.toBase58(),
    mint: chainCfg.mint.toBase58(),
    settlementAuthority: chainCfg.settlementAuthority.toBase58(),
    nodes: NODE_IDS.map((id, j) => ({ id, signKey: chainCfg.nodeSignKeys[j]!.toBase58(), boxKey: toB64(chainCfg.nodeBoxKeys[j]!) })),
    mintDecimals: deployment.mintDecimals,
    minOrders: num("MIN_ORDERS", 3),
    faucet: process.env.FAUCET === "1",
    batchMs,
  }));

  const faucet = process.env.FAUCET === "1" ? new Faucet(conn, adminKeypair(), chainCfg.mint, deployment.mintDecimals) : null;
  app.post<{ Body: { wallet?: string } }>("/faucet", async (req, reply) => {
    if (!faucet) return fail(reply, 404, "faucet is off");
    return faucet.drip(String(req.body?.wallet ?? ""));
  });

  app.get("/batch", async () => engine.publicBatch());
  app.post("/order", async (req) => engine.submit(req.body as SignedOrder));
  app.post("/withdraw", async (req) => engine.withdraw(req.body as SignedWithdrawRequest));

  app.post<{ Params: { node: string } }>("/shares/:node", async (req) => nodeParam(req.params.node).account(req.body as SignedAccountRequest));
  app.get<{ Params: { node: string } }>("/node-view/:node", async (req) => nodeParam(req.params.node).view());

  app.get<{ Querystring: { limit?: string } }>("/batches", async (req) => engine.history(Math.min(200, Number(req.query.limit ?? 50))));

  app.get<{ Querystring: { limit?: string } }>("/liquidations", async (req) => engine.liquidations(Math.min(200, Number(req.query.limit ?? 50))));

  app.get("/state", async () => {
    const health = await Promise.all(nodes.map((n) => n.health().catch((e: Error) => ({ ok: false, node: n.id, error: e.message }))));
    return { cluster: cluster(), engine: engine.status(), oracle: oracle.status(), mark: oracle.mark()?.micro.toString() ?? null, nodes: health };
  });

  app.post<{ Body: { priceUsd?: string | null } }>("/admin/price", async (req, reply) => {
    if (!ADMIN_TOKEN || req.headers.authorization !== `Bearer ${ADMIN_TOKEN}`) return fail(reply, 401, "admin token required");
    const p = req.body?.priceUsd;
    if (p !== null && p !== undefined && p !== "" && !(Number(p) > 0)) return fail(reply, 400, "priceUsd must be a positive number or null");
    oracle.setOverride(p === null || p === undefined || p === "" ? null : usdToMicro(Number(p)));
    broadcast({ type: "mark", mark: oracle.mark()?.micro.toString() ?? null, override: oracle.status().override });
    return oracle.status();
  });

  app.register(async (scoped) => {
    scoped.get("/ws", { websocket: true }, (socket) => {
      sockets.add(socket);
      socket.send(JSON.stringify({ type: "hello", batch: engine.publicBatch(), mark: oracle.mark()?.micro.toString() ?? null, ts: Date.now() }));
      socket.on("close", () => sockets.delete(socket));
    });
  });

  // Price ticks for the UI, and the last 2 hours of them for charts (public data, memory only).
  const marks: [number, string][] = [];
  setInterval(() => {
    const m = oracle.mark()?.micro.toString() ?? null;
    if (m) {
      marks.push([Date.now(), m]);
      if (marks.length > 3600) marks.shift();
    }
    broadcast({ type: "mark", mark: m });
  }, 2_000).unref();
  app.get<{ Querystring: { since?: string } }>("/marks", async (req) => {
    const since = Number(req.query.since ?? 0);
    return marks.filter(([t]) => t > since);
  });

  await engine.start();
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`sequencer on ${cluster()} (${source} price) listening on ${HOST}:${PORT}; next batch ${engine.publicBatch().batchId}`);

  const shutdown = async () => {
    engine.stop();
    oracle.stop();
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
