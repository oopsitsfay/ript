/**
 * Phase 2 proof: deposit, withdraw and commit_batch work on the cluster, from a script.
 *
 *   1. fresh pseudonymous trading key, funded with a little SOL and 100 mock USDC by the admin
 *   2. deposit 100 USDC into the vault
 *   3. settlement authority signs (account, 25 USDC, nonce) → withdraw 25 USDC
 *   4. commit_batch for the next 10 batch ids
 * Every step is checked against on-chain state, and explorer links are printed.
 *
 * Usage: RIPT_CLUSTER=devnet pnpm chain:smoke
 */

import { createHash } from "node:crypto";
import nacl from "tweetnacl";
import { AnchorProvider } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAccount, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import {
  batchPda,
  commitBatchIx,
  configPda,
  depositIx,
  getProgram,
  KeypairWallet,
  traderPda,
  vaultPda,
  withdrawIxs,
  withdrawMessage,
} from "@ript/vault-client";
import { adminKeypair, cluster, connection, explorer, pk, readDeployment, settlementKeypair } from "@ript/runtime";

function check(cond: boolean, what: string): void {
  if (!cond) throw new Error(`check failed: ${what}`);
  console.log(`  ✓ ${what}`);
}

async function main(): Promise<void> {
  const d = readDeployment();
  if (!d) throw new Error(`no deployment for ${cluster()}: run \`pnpm chain:setup\` first`);
  const conn = connection();
  const admin = adminKeypair();
  const settlement = settlementKeypair();
  const mint = pk(d.mint);
  const USDC = 10n ** BigInt(d.mintDecimals);
  const trader = Keypair.generate();
  console.log(`cluster ${cluster()}  trader ${trader.publicKey.toBase58()}`);

  // 1. fund the trading key from the admin (no faucet needed)
  await sendAndConfirmTransaction(
    conn,
    new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: trader.publicKey, lamports: 0.02 * LAMPORTS_PER_SOL })),
    [admin],
  );
  const ata = await getOrCreateAssociatedTokenAccount(conn, admin, mint, trader.publicKey);
  await mintTo(conn, admin, mint, ata.address, admin, 100n * USDC);
  console.log("1. funded trading key with 0.02 SOL and 100 mock USDC");

  const provider = new AnchorProvider(conn, new KeypairWallet(trader), { commitment: "confirmed" });
  const program = getProgram(provider);
  const vaultBefore = (await getAccount(conn, vaultPda())).amount;

  // 2. deposit
  const depSig = await provider.sendAndConfirm(
    new Transaction().add(await depositIx(program, { owner: trader.publicKey, mint, ownerToken: ata.address, amount: 100n * USDC })),
  );
  console.log(`2. deposit 100  ${explorer("tx", depSig)}`);
  let acct = await program.account.traderAccount.fetch(traderPda(trader.publicKey));
  check(acct.collateral.toString() === (100n * USDC).toString(), "collateral = 100 USDC");
  check((await getAccount(conn, vaultPda())).amount === vaultBefore + 100n * USDC, "vault +100 USDC");

  // 3. settlement-signed withdrawal
  const amount = 25n * USDC;
  const nonce = BigInt(acct.withdrawNonce.toString());
  const signature = nacl.sign.detached(withdrawMessage(traderPda(trader.publicKey), amount, nonce), settlement.secretKey);
  const wdSig = await provider.sendAndConfirm(
    new Transaction().add(
      ...(await withdrawIxs(program, {
        owner: trader.publicKey, mint, destination: ata.address, amount, nonce,
        settlementAuthority: settlement.publicKey, signature,
      })),
    ),
  );
  console.log(`3. withdraw 25  ${explorer("tx", wdSig)}`);
  acct = await program.account.traderAccount.fetch(traderPda(trader.publicKey));
  check(acct.collateral.toString() === (75n * USDC).toString(), "collateral = 75 USDC");
  check(acct.withdrawNonce.toString() === (nonce + 1n).toString(), "withdraw nonce incremented");
  check((await getAccount(conn, ata.address)).amount === 25n * USDC, "trader received 25 USDC");

  // 4. commit the next 10 batch ids
  const settleProvider = new AnchorProvider(conn, new KeypairWallet(settlement), { commitment: "confirmed" });
  const settleProgram = getProgram(settleProvider);
  const balance = await conn.getBalance(settlement.publicKey);
  if (balance < 0.01 * LAMPORTS_PER_SOL) {
    await sendAndConfirmTransaction(
      conn,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: settlement.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })),
      [admin],
    );
    console.log("   topped up settlement authority with 0.05 SOL for commit fees");
  }
  const start = BigInt((await settleProgram.account.config.fetch(configPda())).nextBatchId.toString());
  const end = start + 9n;
  const root = createHash("sha256").update(`ript-smoke-${start}-${Date.now()}`).digest();
  const cbSig = await settleProvider.sendAndConfirm(
    new Transaction().add(
      await commitBatchIx(settleProgram, { authority: settlement.publicKey, startBatchId: start, endBatchId: end, root, clearingPrice: 100_000_000, volume: 0 }),
    ),
  );
  console.log(`4. commit_batch ${start}..${end}  ${explorer("tx", cbSig)}`);
  const rec = await settleProgram.account.batchRecord.fetch(batchPda(start));
  check(rec.endBatchId.toString() === end.toString(), `batch record ${start}..${end} stored`);
  check(Buffer.from(rec.root).equals(root), "batch root matches");
  check((await settleProgram.account.config.fetch(configPda())).nextBatchId.toString() === (end + 1n).toString(), "next batch id advanced");

  console.log("\nsmoke test passed");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
