/**
 * Devnet test faucet (hackathon convenience, off unless FAUCET=1): mints mock USDC to a
 * wallet and, if it has almost no SOL, sends a little for fees. Uses the deployer key,
 * which is the mock-USDC mint authority. Rate-limited per wallet and overall.
 */

import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction, type Connection, type Keypair } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";

export class Faucet {
  private last = new Map<string, number>();
  private recent: number[] = [];

  constructor(
    private readonly conn: Connection,
    private readonly authority: Keypair,
    private readonly mint: PublicKey,
    private readonly decimals: number,
    private readonly usdc = 1_000,
    private readonly sol = 0.05,
    private readonly perWalletMs = 10 * 60_000,
    private readonly perHour = 60,
  ) {}

  async drip(walletStr: string): Promise<{ signature: string; usdc: number; sol: number }> {
    let wallet: PublicKey;
    try {
      wallet = new PublicKey(walletStr);
    } catch {
      throw Object.assign(new Error("bad wallet address"), { status: 400 });
    }
    const now = Date.now();
    this.recent = this.recent.filter((t) => now - t < 3_600_000);
    const prev = this.last.get(wallet.toBase58());
    if (prev && now - prev < this.perWalletMs) {
      throw Object.assign(new Error(`faucet: once per ${this.perWalletMs / 60_000} min per wallet`), { status: 429 });
    }
    if (this.recent.length >= this.perHour) throw Object.assign(new Error("faucet: hourly limit reached"), { status: 429 });
    this.last.set(wallet.toBase58(), now);
    this.recent.push(now);

    const ata = getAssociatedTokenAddressSync(this.mint, wallet);
    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(this.authority.publicKey, ata, wallet, this.mint),
      createMintToInstruction(this.mint, ata, this.authority.publicKey, BigInt(this.usdc) * 10n ** BigInt(this.decimals)),
    );
    let sol = 0;
    if ((await this.conn.getBalance(wallet)) < 0.02 * LAMPORTS_PER_SOL) {
      sol = this.sol;
      tx.add(SystemProgram.transfer({ fromPubkey: this.authority.publicKey, toPubkey: wallet, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
    }
    try {
      const signature = await sendAndConfirmTransaction(this.conn, tx, [this.authority], { commitment: "confirmed" });
      return { signature, usdc: this.usdc, sol };
    } catch (e) {
      this.last.delete(wallet.toBase58());
      throw e;
    }
  }
}
