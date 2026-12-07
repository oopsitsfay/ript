/** Shared helpers for the demo bots and the market maker. */

import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { AnchorProvider } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction, type PublicKey } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { buildAccountRequests, openAccountShares, type Sealed } from "@ript/shares";
import { depositIx, getProgram, KeypairWallet, traderPda } from "@ript/vault-client";
import { adminKeypair, cluster, connection, DATA_DIR, explorer, postJson } from "@ript/runtime";

export const SEQ = process.env.SEQUENCER_URL ?? "http://127.0.0.1:8080";
export const conn = connection();
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface Bot {
  name: string;
  kp: Keypair;
  account: string;
}

export interface PublicBatch {
  batchId: number;
  p0: string;
  ticks: string[];
  closesAt: number;
  orderCount: number;
}

/** A bot's key, kept in data/bots/<cluster>/<name>.json (gitignored). */
export function loadBot(name: string): Bot {
  const dir = join(DATA_DIR, "bots", cluster());
  const path = join(dir, `${name}.json`);
  let kp: Keypair;
  if (existsSync(path)) {
    kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
  } else {
    mkdirSync(dir, { recursive: true });
    kp = Keypair.generate();
    writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  }
  return { name, kp, account: kp.publicKey.toBase58() };
}

/** Top up SOL for fees and, if collateral is below half of `usdc`, mint and deposit `usdc`. */
export async function ensureFunded(bot: Bot, mint: PublicKey, usdc: bigint): Promise<void> {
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

/** The bot's own position, from 3 node answers sealed to it. */
export async function readPosition(bot: Bot): Promise<{ pos: bigint; cost: bigint; lastBatch: number[] }> {
  const { replySecret, requests } = buildAccountRequests(bot.kp.secretKey, bot.account);
  const answers = await Promise.all(requests.map((r) => postJson<Sealed>(`${SEQ}/shares/${r.request.node}`, r)));
  return openAccountShares(replySecret, bot.account, answers);
}
