/** Chain access for the sequencer, which holds the settlement-authority key (hackathon simplification). */

import { AnchorProvider, type Program } from "@anchor-lang/core";
import { PublicKey, Transaction, type Connection, type Keypair } from "@solana/web3.js";
import nacl from "tweetnacl";
import {
  commitBatchIx,
  configPda,
  getProgram,
  KeypairWallet,
  recordLiquidationIx,
  traderPda,
  withdrawMessage,
  type RiptVault,
} from "@ript/vault-client";

export interface ChainConfig {
  settlementAuthority: PublicKey;
  nodeSignKeys: PublicKey[];
  nodeBoxKeys: Uint8Array[];
  nextBatchId: number;
  mint: PublicKey;
}

export interface TraderInfo {
  collateral: bigint;
  withdrawNonce: bigint;
}

export class Chain {
  readonly program: Program<RiptVault>;
  private traderCache = new Map<string, { at: number; info: TraderInfo | null }>();

  constructor(
    readonly conn: Connection,
    readonly settlement: Keypair,
  ) {
    this.program = getProgram(new AnchorProvider(conn, new KeypairWallet(settlement), { commitment: "confirmed" }));
  }

  async config(): Promise<ChainConfig> {
    const c = await this.program.account.config.fetch(configPda());
    return {
      settlementAuthority: c.settlementAuthority,
      nodeSignKeys: c.nodeSignKeys,
      nodeBoxKeys: c.nodeBoxKeys.map((k) => Uint8Array.from(k)),
      nextBatchId: c.nextBatchId.toNumber(),
      mint: c.mint,
    };
  }

  /** On-chain trading account, cached for `maxAgeMs`. Null if it was never opened. */
  async trader(account: string, maxAgeMs = 3_000): Promise<TraderInfo | null> {
    const hit = this.traderCache.get(account);
    if (hit && Date.now() - hit.at < maxAgeMs) return hit.info;
    const a = await this.program.account.traderAccount.fetchNullable(traderPda(new PublicKey(account)));
    const info = a ? { collateral: BigInt(a.collateral.toString()), withdrawNonce: BigInt(a.withdrawNonce.toString()) } : null;
    this.traderCache.set(account, { at: Date.now(), info });
    return info;
  }

  async commitBatch(startBatchId: number, endBatchId: number, root: Uint8Array, clearingPrice: bigint, volume: bigint): Promise<string> {
    const ix = await commitBatchIx(this.program, {
      authority: this.settlement.publicKey,
      startBatchId,
      endBatchId,
      root,
      clearingPrice,
      volume,
    });
    return this.program.provider.sendAndConfirm!(new Transaction().add(ix));
  }

  async recordLiquidation(account: string, batchId: number): Promise<string> {
    const ix = await recordLiquidationIx(this.program, { authority: this.settlement.publicKey, traderOwner: new PublicKey(account), batchId });
    return this.program.provider.sendAndConfirm!(new Transaction().add(ix));
  }

  /** Settlement-authority signature the program checks in `withdraw`. */
  signWithdrawal(account: string, amount: bigint, nonce: bigint): Uint8Array {
    return nacl.sign.detached(withdrawMessage(traderPda(new PublicKey(account)), amount, nonce), this.settlement.secretKey);
  }

  configAddress(): PublicKey {
    return configPda();
  }
}
