/**
 * Typed client for the ript_vault program: PDAs, the withdrawal message the
 * settlement authority signs, and instruction builders that pass every account
 * explicitly (accountsStrict), so nothing is resolved implicitly.
 */

import { AnchorProvider, Program, type Wallet } from "@anchor-lang/core";
// bn.js directly: @anchor-lang/core re-exports BN, but Node's ESM loader cannot see that
// re-export in its CommonJS build, so `import { BN } from "@anchor-lang/core"` fails in Node.
import BN from "bn.js";
// explicit, so the client also works in browsers (no global Buffer there)
import { Buffer } from "buffer";
import {
  Ed25519Program,
  Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  type Connection,
  type TransactionInstruction,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { IDL } from "./idl/idl.js";
import type { RiptVault } from "./idl/ript_vault.js";

export { IDL };
export type { RiptVault };

export const PROGRAM_ID = new PublicKey(IDL.address);

export const CONFIG_SEED = "config";
export const VAULT_SEED = "vault";
export const TRADER_SEED = "trader";
export const BATCH_SEED = "batch";
export const LIQUIDATION_SEED = "liq";

/** Must match WITHDRAW_DOMAIN in programs/ript_vault/src/lib.rs. */
export const WITHDRAW_DOMAIN = new TextEncoder().encode("RIPT_WITHDRAW_V1");
export const WITHDRAW_MESSAGE_LEN = 96;

const u64le = (v: bigint | number): Uint8Array => {
  const x = BigInt(v);
  if (x < 0n || x >= 1n << 64n) throw new RangeError(`u64 out of range: ${x}`);
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, x, true);
  return b;
};

/* --------------------------------- PDAs --------------------------------- */

export const configPda = (programId = PROGRAM_ID): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from(CONFIG_SEED)], programId)[0];

export const vaultPda = (programId = PROGRAM_ID): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from(VAULT_SEED)], programId)[0];

export const traderPda = (owner: PublicKey, programId = PROGRAM_ID): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from(TRADER_SEED), owner.toBuffer()], programId)[0];

export const batchPda = (startBatchId: bigint | number, programId = PROGRAM_ID): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from(BATCH_SEED), u64le(startBatchId)], programId)[0];

export const liquidationPda = (traderAccount: PublicKey, batchId: bigint | number, programId = PROGRAM_ID): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from(LIQUIDATION_SEED), traderAccount.toBuffer(), u64le(batchId)], programId)[0];

/* --------------------------- withdrawal message -------------------------- */

/** domain (16) || program id (32) || trader account (32) || amount u64 LE || nonce u64 LE */
export function withdrawMessage(
  traderAccount: PublicKey,
  amount: bigint | number,
  nonce: bigint | number,
  programId = PROGRAM_ID,
): Uint8Array {
  const m = new Uint8Array(WITHDRAW_MESSAGE_LEN);
  m.set(WITHDRAW_DOMAIN, 0);
  m.set(programId.toBytes(), 16);
  m.set(traderAccount.toBytes(), 48);
  m.set(u64le(amount), 80);
  m.set(u64le(nonce), 88);
  return m;
}

/* -------------------------------- program -------------------------------- */

/**
 * Anchor Wallet backed by a Keypair (scripts and services). Anchor's own `Wallet`
 * class is not visible to Node's ESM loader for the same reason as BN.
 */
export class KeypairWallet implements Wallet {
  constructor(readonly payer: Keypair) {}

  get publicKey(): PublicKey {
    return this.payer.publicKey;
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (tx instanceof VersionedTransaction) tx.sign([this.payer]);
    else tx.partialSign(this.payer);
    return tx;
  }

  async signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> {
    for (const tx of txs) await this.signTransaction(tx);
    return txs;
  }
}

export function getProgram(provider: AnchorProvider): Program<RiptVault> {
  return new Program<RiptVault>(IDL, provider);
}

/** Read-only program (fetch accounts) without a wallet. */
export function getReadonlyProgram(connection: Connection): Program<RiptVault> {
  return new Program<RiptVault>(IDL, { connection });
}

const bn = (v: bigint | number): BN => new BN(BigInt(v).toString());

export interface InitializeArgs {
  admin: PublicKey;
  mint: PublicKey;
  settlementAuthority: PublicKey;
  nodeSignKeys: [PublicKey, PublicKey, PublicKey];
  /** X25519 public keys, 32 bytes each */
  nodeBoxKeys: [Uint8Array, Uint8Array, Uint8Array];
  tokenProgram?: PublicKey;
}

export function initializeIx(program: Program<RiptVault>, a: InitializeArgs): Promise<TransactionInstruction> {
  for (const k of a.nodeBoxKeys) if (k.length !== 32) throw new RangeError("node box key must be 32 bytes");
  return program.methods
    .initialize(
      a.settlementAuthority,
      a.nodeSignKeys,
      a.nodeBoxKeys.map((k) => Array.from(k)),
    )
    .accountsStrict({
      admin: a.admin,
      config: configPda(program.programId),
      mint: a.mint,
      vault: vaultPda(program.programId),
      tokenProgram: a.tokenProgram ?? TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export interface DepositArgs {
  /** pseudonymous trading key */
  owner: PublicKey;
  mint: PublicKey;
  /** owner's token account holding the collateral */
  ownerToken: PublicKey;
  amount: bigint | number;
  tokenProgram?: PublicKey;
}

export function depositIx(program: Program<RiptVault>, a: DepositArgs): Promise<TransactionInstruction> {
  return program.methods
    .deposit(bn(a.amount))
    .accountsStrict({
      owner: a.owner,
      config: configPda(program.programId),
      mint: a.mint,
      vault: vaultPda(program.programId),
      traderAccount: traderPda(a.owner, program.programId),
      ownerToken: a.ownerToken,
      tokenProgram: a.tokenProgram ?? TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export interface WithdrawArgs {
  owner: PublicKey;
  mint: PublicKey;
  destination: PublicKey;
  amount: bigint | number;
  nonce: bigint | number;
  settlementAuthority: PublicKey;
  /** settlement authority's 64-byte ed25519 signature over withdrawMessage(...) */
  signature: Uint8Array;
  tokenProgram?: PublicKey;
}

/**
 * Returns [ed25519 precompile ix, withdraw ix]. They must be sent in this order,
 * adjacent, in one transaction: the program reads the instruction just before it.
 */
export async function withdrawIxs(program: Program<RiptVault>, a: WithdrawArgs): Promise<[TransactionInstruction, TransactionInstruction]> {
  const traderAccount = traderPda(a.owner, program.programId);
  const message = withdrawMessage(traderAccount, a.amount, a.nonce, program.programId);
  const sigIx = Ed25519Program.createInstructionWithPublicKey({
    publicKey: a.settlementAuthority.toBytes(),
    message,
    signature: a.signature,
  });
  const ix = await program.methods
    .withdraw(bn(a.amount), bn(a.nonce))
    .accountsStrict({
      owner: a.owner,
      config: configPda(program.programId),
      mint: a.mint,
      vault: vaultPda(program.programId),
      traderAccount,
      destination: a.destination,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      tokenProgram: a.tokenProgram ?? TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [sigIx, ix];
}

export interface CommitBatchArgs {
  authority: PublicKey;
  startBatchId: bigint | number;
  endBatchId: bigint | number;
  /** 32-byte hash over the order ciphertexts in the range */
  root: Uint8Array;
  clearingPrice: bigint | number;
  volume: bigint | number;
}

export function commitBatchIx(program: Program<RiptVault>, a: CommitBatchArgs): Promise<TransactionInstruction> {
  if (a.root.length !== 32) throw new RangeError("root must be 32 bytes");
  return program.methods
    .commitBatch(bn(a.startBatchId), bn(a.endBatchId), Array.from(a.root), bn(a.clearingPrice), bn(a.volume))
    .accountsStrict({
      authority: a.authority,
      config: configPda(program.programId),
      batchRecord: batchPda(a.startBatchId, program.programId),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export interface RecordLiquidationArgs {
  authority: PublicKey;
  /** the trading key (owner) of the liquidated account */
  traderOwner: PublicKey;
  batchId: bigint | number;
}

export function recordLiquidationIx(program: Program<RiptVault>, a: RecordLiquidationArgs): Promise<TransactionInstruction> {
  const traderAccount = traderPda(a.traderOwner, program.programId);
  return program.methods
    .recordLiquidation(bn(a.batchId))
    .accountsStrict({
      authority: a.authority,
      config: configPda(program.programId),
      traderAccount,
      liquidationRecord: liquidationPda(traderAccount, a.batchId, program.programId),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}
