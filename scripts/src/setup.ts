/**
 * One-time, idempotent setup for a cluster (after the program is deployed):
 *   1. create keys/settlement.json and keys/node-{a,b,c}.json if missing
 *   2. create the mock USDC mint (6 decimals, admin is mint authority) if missing
 *   3. initialize the ript_vault config + vault if missing
 *   4. write deployments/<cluster>.json
 *
 * Re-running is safe. If the on-chain config already exists but does not match the
 * local keys, it stops and explains instead of overwriting anything.
 *
 * Usage: RIPT_CLUSTER=devnet pnpm chain:setup
 */

import { AnchorProvider } from "@anchor-lang/core";
import { LAMPORTS_PER_SOL, PublicKey, Transaction } from "@solana/web3.js";
import { createMint, getMint } from "@solana/spl-token";
import { configPda, getProgram, initializeIx, KeypairWallet, PROGRAM_ID, vaultPda } from "@ript/vault-client";
import {
  adminKeypair,
  cluster,
  connection,
  deploymentPath,
  explorer,
  NODE_IDS,
  nodeKeys,
  pk,
  readDeployment,
  rpcUrl,
  settlementKeypair,
  writeDeployment,
  type Deployment,
} from "@ript/runtime";

const MINT_DECIMALS = 6;

async function main(): Promise<void> {
  const c = cluster();
  const conn = connection();
  const admin = adminKeypair();
  console.log(`cluster   ${c} (${rpcUrl()})`);
  console.log(`program   ${PROGRAM_ID.toBase58()}`);
  console.log(`admin     ${admin.publicKey.toBase58()}  ${(await conn.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL`);

  const programInfo = await conn.getAccountInfo(PROGRAM_ID);
  if (!programInfo?.executable) {
    throw new Error(`program ${PROGRAM_ID.toBase58()} is not deployed on ${c}: run \`anchor deploy --provider.cluster ${c}\` first`);
  }

  // 1. keys
  const settlement = settlementKeypair(true);
  const nodes = NODE_IDS.map((id) => nodeKeys(id, true));
  console.log(`settle    ${settlement.publicKey.toBase58()}`);

  // 2. mint
  const prev = readDeployment(c);
  let mint = prev?.mint ? pk(prev.mint) : null;
  if (mint) {
    try {
      const m = await getMint(conn, mint);
      if (m.decimals !== MINT_DECIMALS) throw new Error(`mint ${mint.toBase58()} has ${m.decimals} decimals, expected ${MINT_DECIMALS}`);
      console.log(`mint      ${mint.toBase58()} (existing)`);
    } catch (e) {
      if (e instanceof Error && e.message.includes("decimals")) throw e;
      console.log(`mint      ${mint.toBase58()} from ${deploymentPath(c)} not found on chain; creating a new one`);
      mint = null;
    }
  }
  if (!mint) {
    mint = await createMint(conn, admin, admin.publicKey, null, MINT_DECIMALS);
    console.log(`mint      ${mint.toBase58()} (created)  ${explorer("address", mint.toBase58())}`);
  }

  // 3. config
  const provider = new AnchorProvider(conn, new KeypairWallet(admin), { commitment: "confirmed" });
  const program = getProgram(provider);
  const existing = await program.account.config.fetchNullable(configPda());
  if (existing) {
    const problems: string[] = [];
    if (!existing.mint.equals(mint)) problems.push(`mint on chain ${existing.mint.toBase58()} ≠ ${mint.toBase58()}`);
    if (!existing.settlementAuthority.equals(settlement.publicKey)) problems.push(`settlement authority on chain ${existing.settlementAuthority.toBase58()} ≠ keys/settlement.json`);
    nodes.forEach((n, i) => {
      if (!existing.nodeSignKeys[i]!.equals(new PublicKey(n.sign.publicKey)))
        problems.push(`node ${n.id} sign key differs from keys/node-${n.id}.json`);
      if (Buffer.compare(Buffer.from(existing.nodeBoxKeys[i]!), Buffer.from(n.box.publicKey)) !== 0)
        problems.push(`node ${n.id} box key differs from keys/node-${n.id}.json`);
    });
    if (problems.length) {
      throw new Error(
        `config already initialized on ${c} with different values:\n  - ${problems.join("\n  - ")}\n` +
          `The config PDA can only be initialized once per program id. Restore the original keys/ and deployments/${c}.json, ` +
          `or deploy under a new program id.`,
      );
    }
    console.log(`config    ${configPda().toBase58()} (existing, matches local keys)`);
  } else {
    const ix = await initializeIx(program, {
      admin: admin.publicKey,
      mint,
      settlementAuthority: settlement.publicKey,
      nodeSignKeys: [new PublicKey(nodes[0]!.sign.publicKey), new PublicKey(nodes[1]!.sign.publicKey), new PublicKey(nodes[2]!.sign.publicKey)],
      nodeBoxKeys: [nodes[0]!.box.publicKey, nodes[1]!.box.publicKey, nodes[2]!.box.publicKey],
    });
    const sig = await provider.sendAndConfirm(new Transaction().add(ix));
    console.log(`config    ${configPda().toBase58()} (initialized)  ${explorer("tx", sig)}`);
  }

  // 4. deployment record
  const d: Deployment = {
    cluster: c,
    programId: PROGRAM_ID.toBase58(),
    mint: mint.toBase58(),
    mintDecimals: MINT_DECIMALS,
    config: configPda().toBase58(),
    vault: vaultPda().toBase58(),
    admin: admin.publicKey.toBase58(),
    settlementAuthority: settlement.publicKey.toBase58(),
    nodes: nodes.map((n) => ({
      id: n.id,
      signPubkey: new PublicKey(n.sign.publicKey).toBase58(),
      boxPubkey: Buffer.from(n.box.publicKey).toString("base64"),
    })),
    updatedAt: new Date().toISOString(),
  };
  writeDeployment(d);
  console.log(`wrote     ${deploymentPath(c)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
