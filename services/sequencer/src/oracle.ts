/**
 * Reference price for the batch grid, mark price and funding.
 *
 * Source "pyth": the Pyth SOL/USD push feed account on Solana (sponsored, updated by Pyth),
 * read directly from chain. Validated: owner is the Pyth receiver program, feed id is SOL/USD,
 * verification level is Full, and the update is not older than PYTH_MAX_AGE_SEC.
 * Source "fixed": FIXED_PRICE_USD (for localnet, where the feed does not exist).
 * A demo override (POST /admin/price) replaces either until cleared.
 */

import { PublicKey, type Connection } from "@solana/web3.js";

/** Pyth Solana Receiver program (owns PriceUpdateV2 accounts). */
export const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/** Pyth push oracle program, whose PDA [shard u16 LE, feed id] holds the sponsored feed. */
export const PYTH_PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
export const SOL_USD_FEED_ID = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

export function pythFeedAccount(feedIdHex = SOL_USD_FEED_ID, shard = 0): PublicKey {
  const s = Buffer.alloc(2);
  s.writeUInt16LE(shard);
  return PublicKey.findProgramAddressSync([s, Buffer.from(feedIdHex, "hex")], PYTH_PUSH_ORACLE)[0];
}

export interface PriceReading {
  /** micro-USD */
  micro: bigint;
  /** unix seconds of the source update */
  publishTime: number;
  source: "pyth" | "fixed" | "override";
}

/** Decode a PriceUpdateV2 account into micro-USD. Throws on anything unexpected. */
export function decodePriceUpdateV2(data: Buffer, feedIdHex = SOL_USD_FEED_ID): { micro: bigint; publishTime: number } {
  let o = 8 + 32; // discriminator + write_authority
  const level = data[o];
  if (level !== 1) throw new Error("price update is not fully verified");
  o += 1; // VerificationLevel::Full has no payload
  const feed = data.subarray(o, o + 32).toString("hex");
  if (feed !== feedIdHex) throw new Error("price update is for another feed");
  o += 32;
  const price = data.readBigInt64LE(o);
  o += 8 + 8; // price, conf
  const expo = data.readInt32LE(o);
  o += 4;
  const publishTime = Number(data.readBigInt64LE(o));
  if (price <= 0n) throw new Error("non-positive price");
  const shift = expo + 6; // to micro-USD
  const micro = shift >= 0 ? price * 10n ** BigInt(shift) : (price + 10n ** BigInt(-shift) / 2n) / 10n ** BigInt(-shift);
  return { micro, publishTime };
}

export class Oracle {
  private last: PriceReading | null = null;
  private override: bigint | null = null;
  private timer?: NodeJS.Timeout;
  lastError: string | null = null;

  constructor(
    private readonly conn: Connection,
    readonly source: "pyth" | "fixed",
    private readonly fixedMicro: bigint,
    private readonly maxAgeSec: number,
    private readonly account: PublicKey = pythFeedAccount(),
  ) {}

  async start(): Promise<void> {
    if (this.source === "fixed") {
      this.last = { micro: this.fixedMicro, publishTime: Math.floor(Date.now() / 1000), source: "fixed" };
      return;
    }
    await this.poll();
    if (!this.last) throw new Error(`could not read Pyth SOL/USD at ${this.account.toBase58()}: ${this.lastError}`);
    this.timer = setInterval(() => void this.poll(), 2_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async poll(): Promise<void> {
    try {
      const info = await this.conn.getAccountInfo(this.account);
      if (!info) throw new Error("feed account not found");
      if (!info.owner.equals(PYTH_RECEIVER)) throw new Error("feed account not owned by the Pyth receiver");
      const { micro, publishTime } = decodePriceUpdateV2(info.data);
      this.last = { micro, publishTime, source: "pyth" };
      this.lastError = null;
    } catch (e) {
      this.lastError = (e as Error).message;
    }
  }

  setOverride(micro: bigint | null): void {
    this.override = micro;
  }

  /** Oracle price, ignoring the override. Null if the source is stale. */
  oracle(): PriceReading | null {
    if (!this.last) return null;
    if (this.source === "pyth" && Date.now() / 1000 - this.last.publishTime > this.maxAgeSec) return null;
    return this.last;
  }

  /** Mark price: the override if set, else the oracle. */
  mark(): PriceReading | null {
    if (this.override !== null) return { micro: this.override, publishTime: Math.floor(Date.now() / 1000), source: "override" };
    return this.oracle();
  }

  status(): { source: string; override: string | null; oracle: string | null; publishTime: number | null; error: string | null } {
    return {
      source: this.source,
      override: this.override?.toString() ?? null,
      oracle: this.last?.micro.toString() ?? null,
      publishTime: this.last?.publishTime ?? null,
      error: this.lastError,
    };
  }
}
