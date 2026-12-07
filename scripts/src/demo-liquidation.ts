/**
 * Phase 6 proof, against a running sequencer + 3 nodes (run WITHOUT the market maker):
 *   - a fresh trader L deposits 20 USDC and goes long 1 SOL (~7.5x); S takes the other side;
 *   - the mark is moved (admin override) to just above L's liquidation price: no liquidation;
 *   - the mark is moved just below it: the check (fallback: node a) answers "yes" for L only,
 *     every node moves L's position to the insurance account, and record_liquidation lands on
 *     chain with the account id and batch id only;
 *   - L reads its own position: flat. The public record never shows size or price.
 *
 * Usage: ADMIN_TOKEN=… SEQUENCER_URL=http://127.0.0.1:8080 RIPT_CLUSTER=localnet pnpm demo:liquidation
 * The sequencer needs the same ADMIN_TOKEN and LIQ_EVERY > 0 (default 5).
 */

import { LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { buildSignedOrder, COST_SCALE, SCALE, type Order } from "@ript/shares";
import { configPda, getReadonlyProgram, liquidationPda, traderPda } from "@ript/vault-client";
import { adminKeypair, cluster, explorer, getJson, pk, postJson, readDeployment, settlementKeypair } from "@ript/runtime";
import { conn, ensureFunded, loadBot, readPosition, SEQ, sleep, type Bot, type PublicBatch } from "./bots.js";

const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";

function check(cond: boolean, what: string): void {
  if (!cond) throw new Error(`check failed: ${what}`);
  console.log(`  ✓ ${what}`);
}

interface Liquidation {
  id: number;
  account: string;
  batchId: number;
  mark: string;
  checker: string;
  signature?: string;
}

async function setPrice(usd: number | null): Promise<void> {
  const r = await fetch(`${SEQ}/admin/price`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ADMIN_TOKEN}` },
    body: JSON.stringify({ priceUsd: usd === null ? null : usd.toFixed(4) }),
  });
  if (!r.ok) throw new Error(`admin/price: ${r.status} ${await r.text()}`);
}

/** Wait until the engine has run past `batches` more batches (so at least one liquidation round). */
async function waitBatches(batches: number): Promise<void> {
  const start = (await getJson<{ engine: { lastAppliedBatch: number } }>(`${SEQ}/state`)).engine.lastAppliedBatch;
  while ((await getJson<{ engine: { lastAppliedBatch: number } }>(`${SEQ}/state`)).engine.lastAppliedBatch < start + batches) await sleep(300);
}

async function main(): Promise<void> {
  if (!ADMIN_TOKEN) throw new Error("set ADMIN_TOKEN (same as the sequencer's)");
  const d = readDeployment();
  if (!d) throw new Error(`no deployment for ${cluster()}: run \`pnpm chain:setup\` first`);
  const mint = pk(d.mint);
  const USDC = 10n ** BigInt(d.mintDecimals);
  const state = await getJson<{ engine: { liquidations: { every: number } } }>(`${SEQ}/state`);
  const every = state.engine.liquidations.every;
  if (!every) throw new Error("the sequencer runs with LIQ_EVERY=0 (liquidations off)");
  console.log(`cluster ${cluster()}  sequencer ${SEQ}  liquidation check every ${every} batches`);

  const cfg = await getReadonlyProgram(conn).account.config.fetch(configPda());
  const boxKeys = cfg.nodeBoxKeys.map((k) => Uint8Array.from(k));

  const settlement = settlementKeypair();
  if ((await conn.getBalance(settlement.publicKey)) < 0.05 * LAMPORTS_PER_SOL) {
    const admin = adminKeypair();
    await sendAndConfirmTransaction(
      conn,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: settlement.publicKey, lamports: 0.2 * LAMPORTS_PER_SOL })),
      [admin],
    );
  }

  await setPrice(null);
  const L = loadBot(`L-${Date.now()}`);
  const S = loadBot("S");
  const C = loadBot("C");
  console.log("\n1. fund: L deposits 20 USDC (fresh key), S and C 1000");
  await ensureFunded(L, mint, 20n * USDC);
  await ensureFunded(S, mint, 1000n * USDC);
  await ensureFunded(C, mint, 1000n * USDC);
  console.log(`  L = ${L.account}`);

  console.log("\n2. L buys 1 SOL at market, S sells 1 SOL, C rests a decoy bid");
  const before = await readPosition(L);
  let price = 0n;
  for (let attempt = 0; attempt < 5 && !price; attempt++) {
    let batch = await getJson<PublicBatch>(`${SEQ}/batch`);
    while (batch.closesAt - Date.now() < 400) {
      await sleep(Math.max(50, batch.closesAt - Date.now() + 50));
      batch = await getJson<PublicBatch>(`${SEQ}/batch`);
    }
    const ticks = batch.ticks.map(BigInt);
    const plan: [Bot, Order][] = [
      [L, { side: "buy", size: 100n, limit: null }],
      [S, { side: "sell", size: 100n, limit: null }],
      [C, { side: "buy", size: 50n, limit: ticks[5]! }],
    ];
    const sent = await Promise.allSettled(
      plan.map(([bot, order]) => postJson(`${SEQ}/order`, buildSignedOrder(bot.kp.secretKey, bot.account, { batchId: batch.batchId, ticks }, order, boxKeys))),
    );
    if (sent.some((s) => s.status === "rejected")) {
      await sleep(1500);
      continue;
    }
    for (let i = 0; i < 100 && !price; i++) {
      const r = (await getJson<{ batchId: number; status: string; price: string }[]>(`${SEQ}/batches?limit=20`)).find((h) => h.batchId === batch.batchId);
      if (r) {
        if (r.status !== "cleared") throw new Error(`batch ${batch.batchId}: ${r.status}`);
        price = BigInt(r.price);
      } else await sleep(300);
    }
  }
  check(price > 0n, `filled at $${(Number(price) / 1e6).toFixed(4)}`);
  let pos = await readPosition(L);
  for (let i = 0; i < 20 && pos.pos === before.pos; i++) {
    await sleep(250);
    pos = await readPosition(L);
  }
  check(pos.pos - before.pos === 100n * SCALE, "L is long 1 SOL (only L can read this)");

  // L's liquidation price, computed here only because the demo knows L's position.
  // equity = 20 + (P − entry)·1 SOL; liquidated when equity < 5% · P  ⇒  P* = (entry − 20) / 0.95
  const entryUsd = Number(pos.cost) / Number(COST_SCALE) / Number(SCALE) / 100 / 1e6;
  const pStar = (entryUsd - 20) / 0.95;
  console.log(`  (demo only) L's entry $${entryUsd.toFixed(4)} → liquidation price ≈ $${pStar.toFixed(2)}`);

  console.log(`\n3. mark → $${(pStar + 2).toFixed(2)} (just above): no liquidation`);
  await setPrice(pStar + 2);
  await waitBatches(every * 2 + 1);
  let liqs = await getJson<Liquidation[]>(`${SEQ}/liquidations?limit=200`);
  check(!liqs.some((l) => l.account === L.account), "L not liquidated");

  console.log(`\n4. mark → $${(pStar - 2).toFixed(2)} (just below): liquidated`);
  await setPrice(pStar - 2);
  let rec: Liquidation | undefined;
  for (let i = 0; i < 120 && !rec?.signature; i++) {
    await sleep(500);
    liqs = await getJson<Liquidation[]>(`${SEQ}/liquidations?limit=200`);
    rec = liqs.find((l) => l.account === L.account);
  }
  check(!!rec, `L liquidated after batch ${rec?.batchId} (checker: ${rec?.checker})`);
  check(!liqs.some((l) => l.account === S.account && l.batchId >= rec!.batchId), "S (short, in profit) not liquidated");
  check(Object.keys(rec!).sort().join() === "account,at,batchId,checker,id,mark,signature", "public record has account, batch, mark, time and tx only: no size, no entry, no liquidation price");
  check(!!rec!.signature, `record_liquidation on chain  ${explorer("tx", rec!.signature!)}`);
  const onChain = await getReadonlyProgram(conn).account.liquidationRecord.fetch(liquidationPda(traderPda(L.kp.publicKey), rec!.batchId));
  check(onChain.batchId.toNumber() === rec!.batchId && onChain.traderAccount.equals(traderPda(L.kp.publicKey)), "on-chain LiquidationRecord = (trader account, batch id)");

  const after = await readPosition(L);
  check(after.pos === 0n, "L reads its own position: flat");

  await setPrice(null);
  console.log("\n  mark override cleared");
  console.log("\ndemo liquidation passed");
}

main().catch(async (e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  await setPrice(null).catch(() => {});
  process.exit(1);
});
