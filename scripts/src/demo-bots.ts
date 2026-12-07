/**
 * Phase 3 proof, against a running sequencer + 3 nodes:
 *   - 2 traders cross (A buys 1 SOL at market, B sells 1 SOL at market; C rests a decoy
 *     bid below the market so the batch has the 3 orders needed to clear);
 *   - each trader reads its own position from the 3 nodes (answers sealed to the trader):
 *     A's change and B's change are equal and opposite, C's is zero;
 *   - what every node sees is noise;
 *   - B withdraws 10 USDC with a margin-checked settlement signature; A's attempt to pull
 *     out (almost) all collateral is refused.
 *
 * Usage: SEQUENCER_URL=http://127.0.0.1:8080 RIPT_CLUSTER=localnet pnpm demo:bots
 */

import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { AnchorProvider } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAccount, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import {
  buildAccountRequests,
  buildSignedOrder,
  buildWithdrawRequest,
  describePosition,
  fromB64,
  openAccountShares,
  SCALE,
  type Order,
  type Sealed,
} from "@ript/shares";
import { configPda, depositIx, getProgram, getReadonlyProgram, KeypairWallet, traderPda, withdrawIxs } from "@ript/vault-client";
import { adminKeypair, cluster, connection, DATA_DIR, explorer, getJson, HttpError, pk, postJson, readDeployment, settlementKeypair } from "@ript/runtime";

const SEQ = process.env.SEQUENCER_URL ?? "http://127.0.0.1:8080";
const conn = connection();

function check(cond: boolean, what: string): void {
  if (!cond) throw new Error(`check failed: ${what}`);
  console.log(`  ✓ ${what}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function botKey(name: string): Keypair {
  const dir = join(DATA_DIR, "bots", cluster());
  const path = join(dir, `${name}.json`);
  if (existsSync(path)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
  mkdirSync(dir, { recursive: true });
  const kp = Keypair.generate();
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

interface Bot {
  name: string;
  kp: Keypair;
  account: string;
}

async function ensureFunded(bot: Bot, mint: ReturnType<typeof pk>, usdc: bigint): Promise<void> {
  const admin = adminKeypair();
  if ((await conn.getBalance(bot.kp.publicKey)) < 0.01 * LAMPORTS_PER_SOL) {
    await sendAndConfirmTransaction(
      conn,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: bot.kp.publicKey, lamports: 0.03 * LAMPORTS_PER_SOL })),
      [admin],
    );
  }
  const program = getProgram(new AnchorProvider(conn, new KeypairWallet(bot.kp), { commitment: "confirmed" }));
  const acct = await program.account.traderAccount.fetchNullable(traderPda(bot.kp.publicKey));
  if (acct && BigInt(acct.collateral.toString()) >= usdc / 2n) return;
  const ata = await getOrCreateAssociatedTokenAccount(conn, admin, mint, bot.kp.publicKey);
  await mintTo(conn, admin, mint, ata.address, admin, usdc);
  const sig = await program.provider.sendAndConfirm!(
    new Transaction().add(await depositIx(program, { owner: bot.kp.publicKey, mint, ownerToken: ata.address, amount: usdc })),
  );
  console.log(`  ${bot.name}: deposited ${usdc / 1_000_000n} USDC  ${explorer("tx", sig)}`);
}

function fmt(pos: bigint, cost: bigint, mark: bigint): string {
  const v = describePosition(pos, cost, mark, 0n);
  return v.side === "flat" ? "flat" : `${v.side} ${v.sizeSol} SOL @ $${v.entryUsd?.toFixed(4)}`;
}

async function readPosition(bot: Bot): Promise<{ pos: bigint; cost: bigint; lastBatch: number[] }> {
  const { replySecret, requests } = buildAccountRequests(bot.kp.secretKey, bot.account);
  const answers = await Promise.all(requests.map((r) => postJson<Sealed>(`${SEQ}/shares/${r.request.node}`, r)));
  return openAccountShares(replySecret, bot.account, answers);
}

interface PublicBatch {
  batchId: number;
  p0: string;
  ticks: string[];
  closesAt: number;
  orderCount: number;
}

interface BatchResult {
  batchId: number;
  status: string;
  iStar: number;
  price: string;
  V: string;
  dust: string;
  reason?: string;
}

async function main(): Promise<void> {
  const d = readDeployment();
  if (!d) throw new Error(`no deployment for ${cluster()}: run \`pnpm chain:setup\` first`);
  const mint = pk(d.mint);
  const USDC = 10n ** BigInt(d.mintDecimals);
  console.log(`cluster ${cluster()}  sequencer ${SEQ}`);

  // Node box keys come from the chain, not from the sequencer.
  const cfg = await getReadonlyProgram(conn).account.config.fetch(configPda());
  const boxKeys = cfg.nodeBoxKeys.map((k) => Uint8Array.from(k));
  const seqCfg = await getJson<{ nodes: { boxKey: string }[] }>(`${SEQ}/config`);
  check(seqCfg.nodes.every((n, j) => Buffer.from(fromB64(n.boxKey)).equals(Buffer.from(boxKeys[j]!))), "sequencer advertises the node keys registered on chain");

  // Commit fees for the settlement authority (localnet / fresh devnet).
  const settlement = settlementKeypair();
  if ((await conn.getBalance(settlement.publicKey)) < 0.05 * LAMPORTS_PER_SOL) {
    const admin = adminKeypair();
    await sendAndConfirmTransaction(
      conn,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: settlement.publicKey, lamports: 0.2 * LAMPORTS_PER_SOL })),
      [admin],
    );
    console.log("  topped up the settlement authority for commit fees");
  }

  const bots: Bot[] = ["A", "B", "C"].map((name) => {
    const kp = botKey(name);
    return { name, kp, account: kp.publicKey.toBase58() };
  });
  console.log("\n1. fund and deposit");
  for (const b of bots) {
    await ensureFunded(b, mint, 1000n * USDC);
    console.log(`  ${b.name} = ${b.account}`);
  }

  console.log("\n2. positions before (each read from 3 sealed node answers)");
  const before = await Promise.all(bots.map(readPosition));
  bots.forEach((b, i) => console.log(`  ${b.name}: ${before[i]!.pos} (lots×SCALE)`));

  console.log("\n3. trade: A buys 1 SOL, B sells 1 SOL (market), C bids 1.5 SOL 1.5% below");
  let result: BatchResult | null = null;
  for (let attempt = 0; attempt < 5 && !result; attempt++) {
    let batch = await getJson<PublicBatch>(`${SEQ}/batch`);
    while (batch.closesAt - Date.now() < 400) {
      await sleep(Math.max(50, batch.closesAt - Date.now() + 50));
      batch = await getJson<PublicBatch>(`${SEQ}/batch`);
    }
    const ticks = batch.ticks.map(BigInt);
    const plan: [Bot, Order][] = [
      [bots[0]!, { side: "buy", size: 100n, limit: null }],
      [bots[1]!, { side: "sell", size: 100n, limit: null }],
      [bots[2]!, { side: "buy", size: 150n, limit: ticks[5]! }],
    ];
    const sent = await Promise.allSettled(
      plan.map(([bot, order]) =>
        postJson<{ receipt: { orderId: string; seq: number } }>(
          `${SEQ}/order`,
          buildSignedOrder(bot.kp.secretKey, bot.account, { batchId: batch.batchId, ticks }, order, boxKeys),
        ),
      ),
    );
    const failed = sent.filter((s) => s.status === "rejected");
    if (failed.length) {
      console.log(`  batch ${batch.batchId}: ${failed.length} order(s) missed (${(failed[0] as PromiseRejectedResult).reason?.message}); retrying`);
      await sleep(1500);
      continue;
    }
    sent.forEach((s, i) => s.status === "fulfilled" && console.log(`  ${plan[i]![0].name}: receipt seq ${s.value.receipt.seq} order ${s.value.receipt.orderId.slice(0, 16)}… in batch ${batch.batchId}`));

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const hist = await getJson<BatchResult[]>(`${SEQ}/batches?limit=20`);
      const r = hist.find((h) => h.batchId === batch.batchId);
      if (r) {
        result = r;
        break;
      }
      await sleep(300);
    }
    if (!result) throw new Error(`no result for batch ${batch.batchId}`);
  }
  if (!result) throw new Error("could not get 3 orders into one batch");
  console.log(`  batch ${result.batchId}: ${result.status}, ${result.V} lots at $${(Number(result.price) / 1e6).toFixed(4)} (tick ${result.iStar}), dust ${result.dust}`);
  check(result.status === "cleared" && result.iStar >= 0, "batch cleared");
  check(result.V === "100", "volume = 100 lots = 1 SOL");

  console.log("\n4. positions after");
  let after = await Promise.all(bots.map(readPosition));
  for (let i = 0; i < 20 && after.some((a) => a.lastBatch.some((l) => l < result!.batchId)); i++) {
    await sleep(250);
    after = await Promise.all(bots.map(readPosition));
  }
  const delta = after.map((a, i) => a.pos - before[i]!.pos);
  const dCost = after.map((a, i) => a.cost - before[i]!.cost);
  bots.forEach((b, i) => console.log(`  ${b.name}: Δpos ${Number(delta[i]!) / Number(SCALE) / 100} SOL   now ${fmt(after[i]!.pos, after[i]!.cost, BigInt(result!.price))}`));
  check(delta[0] === 100n * SCALE, "A is long 1 SOL more");
  check(delta[1] === -delta[0]!, "B's change is equal and opposite to A's");
  check(dCost[1] === -dCost[0]!, "entry cost changes are equal and opposite");
  check(delta[2] === 0n, "C's resting bid did not fill");

  console.log("\n5. what the nodes see");
  for (const n of ["a", "b", "c"]) {
    const v = await getJson<{ recentOrders: { batchId: number; D: string[]; S: string[] }[]; positions: { pos: string; cost: string }[] }>(`${SEQ}/node-view/${n}`);
    const ours = v.recentOrders.filter((o) => o.batchId === result!.batchId);
    const values = [...ours.flatMap((o) => [...o.D, ...o.S]), ...v.positions.flatMap((p) => [p.pos, p.cost])];
    const small = values.filter((h) => BigInt(`0x${h}`) < 1n << 64n);
    console.log(`  node ${n}: ${ours.length} orders of batch ${result.batchId}, e.g. D[18..22] = ${ours[0]?.D.slice(0, 2).join(" ")} …`);
    check(ours.length === 3 && small.length === 0, `node ${n} holds only 127-bit noise (${values.length} values, none look like sizes or prices)`);
  }

  console.log("\n6. withdrawals (margin-checked by the sequencer from 3 node-signed shares: Phase 6 moves this to Arcium)");
  const readOnly = getReadonlyProgram(conn);
  for (const [bot, amount, expectOk] of [
    [bots[1]!, 10n * USDC, true],
    [bots[0]!, BigInt((await readOnly.account.traderAccount.fetch(traderPda(bots[0]!.kp.publicKey))).collateral.toString()) - 1n, false],
  ] as const) {
    const acct = await readOnly.account.traderAccount.fetch(traderPda(bot.kp.publicKey));
    const nonce = BigInt(acct.withdrawNonce.toString());
    const req = buildWithdrawRequest(bot.kp.secretKey, bot.account, amount, nonce);
    try {
      const w = await postJson<{ signature: string }>(`${SEQ}/withdraw`, req);
      check(expectOk, `${bot.name}: withdrawal of ${Number(amount) / 1e6} USDC approved`);
      const program = getProgram(new AnchorProvider(conn, new KeypairWallet(bot.kp), { commitment: "confirmed" }));
      const ata = await getOrCreateAssociatedTokenAccount(conn, bot.kp, mint, bot.kp.publicKey);
      const balBefore = (await getAccount(conn, ata.address)).amount;
      const sig = await program.provider.sendAndConfirm!(
        new Transaction().add(
          ...(await withdrawIxs(program, {
            owner: bot.kp.publicKey,
            mint,
            destination: ata.address,
            amount,
            nonce,
            settlementAuthority: settlement.publicKey,
            signature: fromB64(w.signature),
          })),
        ),
      );
      check((await getAccount(conn, ata.address)).amount === balBefore + amount, `${bot.name}: received ${Number(amount) / 1e6} USDC on chain  ${explorer("tx", sig)}`);
    } catch (e) {
      if (expectOk || !(e instanceof HttpError) || e.status !== 422) throw e;
      check(true, `${bot.name}: withdrawal of ${Number(amount) / 1e6} USDC refused (${e.message})`);
    }
  }

  console.log("\ndemo bots passed");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
