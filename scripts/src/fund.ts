/**
 * Fund a wallet with mock USDC (and optionally SOL from the admin) on the current cluster.
 *
 * Usage: RIPT_CLUSTER=devnet pnpm chain:fund <wallet> [usdc=1000] [sol=0]
 */

import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { adminKeypair, cluster, connection, explorer, pk, readDeployment } from "@ript/runtime";

async function main(): Promise<void> {
  const [walletArg, usdcArg = "1000", solArg = "0"] = process.argv.slice(2);
  if (!walletArg) throw new Error("usage: pnpm chain:fund <wallet> [usdc=1000] [sol=0]");
  const wallet = new PublicKey(walletArg);
  const usdc = Number(usdcArg);
  const sol = Number(solArg);
  if (!(usdc >= 0) || !(sol >= 0)) throw new Error("amounts must be non-negative numbers");

  const d = readDeployment();
  if (!d) throw new Error(`no deployment for ${cluster()}: run \`pnpm chain:setup\` first`);
  const conn = connection();
  const admin = adminKeypair();

  if (usdc > 0) {
    const ata = await getOrCreateAssociatedTokenAccount(conn, admin, pk(d.mint), wallet);
    const amount = BigInt(Math.round(usdc * 10 ** d.mintDecimals));
    const sig = await mintTo(conn, admin, pk(d.mint), ata.address, admin, amount);
    console.log(`minted ${usdc} mock USDC to ${ata.address.toBase58()}  ${explorer("tx", sig)}`);
  }
  if (sol > 0) {
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: wallet, lamports: Math.round(sol * LAMPORTS_PER_SOL) }),
    );
    const sig = await sendAndConfirmTransaction(conn, tx, [admin]);
    console.log(`sent ${sol} SOL to ${wallet.toBase58()}  ${explorer("tx", sig)}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
