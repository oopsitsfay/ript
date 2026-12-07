/**
 * Per-account position state, held as shares by each node. Never reconstructed
 * on a server: the trader's browser fetches all 3 shares and adds them.
 *
 *   pos_j  += buyFill_j − sellFill_j                         (lots × SCALE)
 *   cost_j += (buyFill_j − sellFill_j) × price × COST_SCALE   (raw value units)
 *   funding: cost_j += pos_j × f_ppm × mark                   (f_ppm = f × 10^6 = f × COST_SCALE)
 *   pnl_j   = pos_j × mark × COST_SCALE − cost_j
 *   equity  = collateral × RAW_PER_MICRO_USD + pnl           (collateral added to node a's share only)
 */

import { add, mod, mul, sub } from "./field.js";
import { reconstruct } from "./sharing.js";
import type { FillShare } from "./clearing.js";
import {
  COST_SCALE,
  LOTS_PER_SOL,
  MAINTENANCE_DEN,
  MAINTENANCE_NUM,
  MAX_LEVERAGE,
  RAW_PER_MICRO_USD,
  SCALE,
  abs,
  divRound,
} from "./units.js";

export interface PositionShare {
  pos: bigint;
  cost: bigint;
}

export const emptyPosition = (): PositionShare => ({ pos: 0n, cost: 0n });

/** Apply one batch's fill (shares) at the public clearing price. */
export function applyFill(s: PositionShare, fill: FillShare, priceMicro: bigint): PositionShare {
  const delta = sub(fill.buyFill, fill.sellFill);
  return {
    pos: add(s.pos, delta),
    cost: add(s.cost, mul(delta, mod(priceMicro * COST_SCALE))),
  };
}

/** Apply funding at a public rate (ppm, signed) and public mark price. Longs pay when f > 0. */
export function applyFunding(s: PositionShare, fundingPpm: bigint, markMicro: bigint): PositionShare {
  return { pos: s.pos, cost: add(s.cost, mul(s.pos, mod(fundingPpm * markMicro))) };
}

/** This node's share of unrealised PnL (raw value units). */
export function pnlShare(s: PositionShare, markMicro: bigint): bigint {
  return sub(mul(s.pos, mod(markMicro * COST_SCALE)), s.cost);
}

/** This node's share of equity. Public collateral is added to node a (index 0) only. */
export function equityShare(
  s: PositionShare,
  markMicro: bigint,
  collateralMicro: bigint,
  nodeIndex: number,
): bigint {
  const pnl = pnlShare(s, markMicro);
  return nodeIndex === 0 ? add(pnl, mod(collateralMicro * RAW_PER_MICRO_USD)) : pnl;
}

/** Public funding rate in ppm: clamp((avgClearing − oracle) / oracle, ±0.1%). */
export function fundingRatePpm(avgClearingMicro: bigint, oracleMicro: bigint, capPpm = 1000n): bigint {
  if (oracleMicro <= 0n) return 0n;
  const f = divRound((avgClearingMicro - oracleMicro) * 1_000_000n, oracleMicro);
  return f > capPpm ? capPpm : f < -capPpm ? -capPpm : f;
}

/* ---------- browser-side view, after reconstructing the 3 shares ---------- */

export interface PositionView {
  side: "long" | "short" | "flat";
  /** signed size in SOL */
  sizeSol: number;
  /** average entry price in USD (incl. funding paid), null when flat */
  entryUsd: number | null;
  pnlUsd: number;
  equityUsd: number;
  /** price at which the account becomes liquidatable, null when flat or never */
  liquidationUsd: number | null;
  /** raw reconstructed values, for debugging */
  raw: { pos: bigint; cost: bigint };
}

export function reconstructPosition(shares: readonly PositionShare[]): { pos: bigint; cost: bigint } {
  return {
    pos: reconstruct(shares.map((s) => s.pos)),
    cost: reconstruct(shares.map((s) => s.cost)),
  };
}

/** Equity in raw value units from plaintext pos/cost (browser, Arcium circuit, or fallback). */
export function equityRaw(pos: bigint, cost: bigint, markMicro: bigint, collateralMicro: bigint): bigint {
  return collateralMicro * RAW_PER_MICRO_USD + pos * markMicro * COST_SCALE - cost;
}

/**
 * The liquidation rule (the exact logic of the Arcium circuit and its fallback):
 *   liquidate ⇔ equity < 5% × |pos| × mark
 */
export function isLiquidatable(pos: bigint, cost: bigint, markMicro: bigint, collateralMicro: bigint): boolean {
  if (pos === 0n) return false;
  const eq = equityRaw(pos, cost, markMicro, collateralMicro);
  const maint = abs(pos) * markMicro * COST_SCALE * MAINTENANCE_NUM;
  return eq * MAINTENANCE_DEN < maint;
}

/**
 * Withdrawal rule: after taking `amountMicro` out, equity must stay at or above the
 * initial margin for the open position (|pos| × mark / MAX_LEVERAGE), and never below zero.
 */
export function canWithdraw(pos: bigint, cost: bigint, markMicro: bigint, collateralMicro: bigint, amountMicro: bigint): boolean {
  if (amountMicro <= 0n) return false;
  const after = equityRaw(pos, cost, markMicro, collateralMicro - amountMicro);
  if (after < 0n) return false;
  const initialMargin = abs(pos) * markMicro * COST_SCALE; // × 1/MAX_LEVERAGE below
  return after * MAX_LEVERAGE >= initialMargin;
}

/** Same check taking the 3 nodes' shares: reconstruct, then compare. Used by the Arcium fallback. */
export function isLiquidatableFromShares(
  shares: readonly PositionShare[],
  markMicro: bigint,
  collateralMicro: bigint,
): boolean {
  const { pos, cost } = reconstructPosition(shares);
  return isLiquidatable(pos, cost, markMicro, collateralMicro);
}

export function describePosition(
  pos: bigint,
  cost: bigint,
  markMicro: bigint,
  collateralMicro: bigint,
): PositionView {
  const eq = equityRaw(pos, cost, markMicro, collateralMicro);
  const pnl = pos * markMicro * COST_SCALE - cost;
  const toUsd = (raw: bigint) => Number(divRound(raw, RAW_PER_MICRO_USD)) / 1e6;
  const sizeSol = Number(divRound(pos * 1_000_000n, SCALE * LOTS_PER_SOL)) / 1e6;

  if (pos === 0n) {
    return { side: "flat", sizeSol: 0, entryUsd: null, pnlUsd: toUsd(pnl), equityUsd: toUsd(eq), liquidationUsd: null, raw: { pos, cost } };
  }
  const entryMicro = divRound(cost, pos * COST_SCALE);
  // liq price m solves: C·R − cost + pos·m·CS = (±5%)·|pos|·m·CS
  //   m = (cost − C·R) · 100 / (pos · CS · (100 ∓ 5))      (− for long, + for short)
  const k = pos > 0n ? MAINTENANCE_DEN - MAINTENANCE_NUM : MAINTENANCE_DEN + MAINTENANCE_NUM;
  const num = (cost - collateralMicro * RAW_PER_MICRO_USD) * MAINTENANCE_DEN;
  const den = pos * COST_SCALE * k;
  const liq = divRound(num, den);
  return {
    side: pos > 0n ? "long" : "short",
    sizeSol,
    entryUsd: Number(entryMicro) / 1e6,
    pnlUsd: toUsd(pnl),
    equityUsd: toUsd(eq),
    liquidationUsd: liq > 0n ? Number(liq) / 1e6 : null,
    raw: { pos, cost },
  };
}

