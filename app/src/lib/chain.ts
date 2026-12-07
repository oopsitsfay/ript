/** On-chain actions from the browser: balances, public deposit, withdrawal. */

import {
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  type Connection,
  type Keypair,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { configPda, depositIx, getReadonlyProgram, traderPda, withdrawIxs } from "@ript/vault-client";

/** SOL the trading key keeps for its own fees (withdrawals) and account rent. */
const TRADING_KEY_SOL = 0.02;

export interface OnChainConfig {
  settlementAuthority: PublicKey;
  nodeSignKeys: PublicKey[];
  nodeBoxKeys: Uint8Array[];
  mint: PublicKey;
  nextBatchId: number;
}

export async function readConfig(conn: Connection): Promise<OnChainConfig> {
  const c = await getReadonlyProgram(conn).account.config.fetch(configPda());
  return {
    settlementAuthority: c.settlementAuthority,
    nodeSignKeys: c.nodeSignKeys,
    nodeBoxKeys: c.nodeBoxKeys.map((k) => Uint8Array.from(k)),
    mint: c.mint,
    nextBatchId: Number(c.nextBatchId.toString()),
  };
}

export async function readTrader(conn: Connection, owner: PublicKey): Promise<{ collateral: bigint; withdrawNonce: bigint } | null> {
  const a = await getReadonlyProgram(conn).account.traderAccount.fetchNullable(traderPda(owner));
  return a ? { collateral: BigInt(a.collateral.toString()), withdrawNonce: BigInt(a.withdrawNonce.toString()) } : null;
}

export async function tokenBalance(conn: Connection, mint: PublicKey, owner: PublicKey): Promise<bigint> {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner));
    return BigInt(r.value.amount);
  } catch {
    return 0n;
  }
}

/**
 * Public deposit: one wallet-signed transaction moves USDC from the wallet to
 * the trading key and deposits it into the vault. The transfer links wallet and trading key
 * on chain. Only anonymous Rings would remove that link (roadmap; DECISIONS.md 41).
 */
export async function buildPublicDeposit(
  conn: Connection,
  wallet: PublicKey,
  tradingKey: Keypair,
  mint: PublicKey,
  decimals: number,
  amount: bigint,
): Promise<Transaction> {
  const program = getReadonlyProgram(conn);
  const tk = tradingKey.publicKey;
  const walletAta = getAssociatedTokenAddressSync(mint, wallet);
  const tkAta = getAssociatedTokenAddressSync(mint, tk);
  const tx = new Transaction();
  const sol = await conn.getBalance(tk);
  if (sol < (TRADING_KEY_SOL / 2) * LAMPORTS_PER_SOL) {
    tx.add(SystemProgram.transfer({ fromPubkey: wallet, toPubkey: tk, lamports: Math.round(TRADING_KEY_SOL * LAMPORTS_PER_SOL) - sol }));
  }
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(wallet, tkAta, tk, mint),
    createTransferCheckedInstruction(walletAta, mint, tkAta, wallet, amount, decimals),
    await depositIx(program, { owner: tk, mint, ownerToken: tkAta, amount }),
  );
  tx.feePayer = wallet;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  tx.partialSign(tradingKey);
  return tx;
}

/** Withdraw with the settlement signature; the trading key signs and pays. Funds go to `destinationOwner`'s USDC account. */
export async function sendWithdrawal(
  conn: Connection,
  tradingKey: Keypair,
  mint: PublicKey,
  destinationOwner: PublicKey,
  amount: bigint,
  nonce: bigint,
  settlementAuthority: PublicKey,
  signature: Uint8Array,
): Promise<string> {
  const program = getReadonlyProgram(conn);
  const destination = getAssociatedTokenAddressSync(mint, destinationOwner);
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(tradingKey.publicKey, destination, destinationOwner, mint),
    ...(await withdrawIxs(program, { owner: tradingKey.publicKey, mint, destination, amount, nonce, settlementAuthority, signature })),
  );
  tx.feePayer = tradingKey.publicKey;
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.sign(tradingKey);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`withdraw failed: ${JSON.stringify(res.value.err)}`);
  return sig;
}

export const explorerTx = (sig: string, cluster: string) =>
  `https://explorer.solana.com/tx/${sig}?cluster=${cluster === "devnet" ? "devnet" : `custom&customUrl=${encodeURIComponent("http://127.0.0.1:8899")}`}`;
export const explorerAddr = (a: string, cluster: string) =>
  `https://explorer.solana.com/address/${a}?cluster=${cluster === "devnet" ? "devnet" : `custom&customUrl=${encodeURIComponent("http://127.0.0.1:8899")}`}`;
