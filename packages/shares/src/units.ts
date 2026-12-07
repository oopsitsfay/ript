/**
 * Units used everywhere in Ript. All are integers (bigint).
 *
 *   size        base lots, 1 lot = 0.01 SOL                         (LOTS_PER_SOL = 100)
 *   price       micro-USD (1 USD = 1_000_000)
 *   collateral  micro-USD (mock USDC has 6 decimals, so 1 unit = 1 micro-USD)
 *   pos         lots × SCALE                                        (pro-rata fills carry SCALE)
 *   cost        lots × SCALE × micro-USD × COST_SCALE                (extra scale so funding needs no division)
 *   pnl/equity  same units as cost ("raw value units")
 *
 * raw value units → micro-USD: divide by RAW_PER_MICRO_USD. This division only
 * ever happens in the trader's browser after reconstruction, never on a share.
 */

export const LOTS_PER_SOL = 100n;
export const MICRO = 1_000_000n;
export const SCALE = 1_000_000n;
export const COST_SCALE = 1_000_000n;

/** raw value units per micro-USD: SCALE × COST_SCALE × LOTS_PER_SOL. */
export const RAW_PER_MICRO_USD = SCALE * COST_SCALE * LOTS_PER_SOL;

export const MAX_LEVERAGE = 10n;
/** Maintenance margin, 5%, as a ratio of notional. */
export const MAINTENANCE_NUM = 5n;
export const MAINTENANCE_DEN = 100n;

/** Hard upper bound on a single order, in lots (1,000,000 SOL). Keeps every product far below p/2. */
export const MAX_ORDER_LOTS = 100_000_000n;

export const usdToMicro = (usd: number): bigint => BigInt(Math.round(usd * 1e6));
export const microToUsd = (micro: bigint): number => Number(micro) / 1e6;
export const solToLots = (sol: number): bigint => BigInt(Math.round(sol * 100));
export const lotsToSol = (lots: bigint): number => Number(lots) / 100;

/** Integer division rounding half away from zero. */
export function divRound(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new RangeError("division by zero");
  const neg = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (2n * ad);
  return neg ? -q : q;
}

export const abs = (x: bigint): bigint => (x < 0n ? -x : x);

/** Notional of `lots` at `price` (micro-USD). */
export const notionalMicro = (lots: bigint, priceMicro: bigint): bigint =>
  (lots * priceMicro) / LOTS_PER_SOL;

/**
 * Largest order (in lots) that public collateral allows at the given leverage.
 * Client-side clamp: nodes cannot check this on secret sizes (see README limitations).
 */
export function maxOrderLots(collateralMicro: bigint, priceMicro: bigint, leverage: bigint): bigint {
  const lev = leverage > MAX_LEVERAGE ? MAX_LEVERAGE : leverage < 1n ? 1n : leverage;
  if (priceMicro <= 0n) return 0n;
  const lots = (collateralMicro * lev * LOTS_PER_SOL) / priceMicro;
  return lots > MAX_ORDER_LOTS ? MAX_ORDER_LOTS : lots;
}
