/**
 * Frequent batch auction over secret-shared orders. Needs only addition and
 * multiplication by public scalars, so no MPC round-trips.
 *
 *  1. Each node sums its D_j and S_j shares across all orders in the batch.   (nodeSum)
 *  2. The sequencer adds the 3 node sums → public aggregate depth D[i], S[i]. (combineNodeSums)
 *  3. Clearing tick i* maximises V = min(D[i], S[i]); tie → closest to mid.   (clearBatch)
 *  4. Public pro-rata ratios rB = V·SCALE / D[i*], rS = V·SCALE / S[i*].
 *  5. Each node computes per-order fill shares locally:                        (nodeFill)
 *       buyFill_j = D_j[i*] × rB,  sellFill_j = S_j[i*] × rS
 *     An order that does not cross i* holds 0 there, so it fills 0. No comparisons.
 *  6. Rounding dust (buy total − sell total) is booked to a public backstop account.
 */

import { addVectors, reconstructVector, scaleShare, type Vector } from "./sharing.js";
import { K, MID_TICK, type OrderShare } from "./order.js";
import { SCALE, divRound } from "./units.js";

/** Minimum orders in a batch before aggregate depth may be revealed. Otherwise roll over. */
export const MIN_ORDERS_PER_BATCH = 3;

export interface NodeSum {
  D: Vector;
  S: Vector;
}

export interface FillShare {
  buyFill: bigint;
  sellFill: bigint;
}

export type ClearingResult =
  | { status: "rollover"; reason: string }
  | {
      status: "cleared";
      /** public aggregate depth per tick */
      D: bigint[];
      S: bigint[];
      /** clearing tick index, or -1 when nothing trades */
      iStar: number;
      price: bigint;
      /** matched volume in lots */
      V: bigint;
      rB: bigint;
      rS: bigint;
      /** total long fill across all buy orders, in lots × SCALE */
      buyTotal: bigint;
      /** total short fill across all sell orders, in lots × SCALE */
      sellTotal: bigint;
      /** buyTotal − sellTotal; the backstop account takes −dust so positions net to zero */
      dust: bigint;
    };

/** Step 1, run by each node on its own shares only. */
export function nodeSum(orderShares: readonly OrderShare[]): NodeSum {
  return {
    D: addVectors(orderShares.map((o) => o.D), K),
    S: addVectors(orderShares.map((o) => o.S), K),
  };
}

/** Step 2, run by the sequencer: reveals aggregate depth only. */
export function combineNodeSums(sums: readonly NodeSum[]): { D: bigint[]; S: bigint[] } {
  const D = reconstructVector(sums.map((s) => s.D));
  const S = reconstructVector(sums.map((s) => s.S));
  for (const x of [...D, ...S]) {
    if (x < 0n) throw new Error("negative aggregate depth: malformed order shares in batch");
  }
  return { D, S };
}

/** Steps 3–4 (and 6), run by the sequencer on public aggregates. */
export function clearBatch(
  D: readonly bigint[],
  S: readonly bigint[],
  ticks: readonly bigint[],
  orderCount: number,
  minOrders: number = MIN_ORDERS_PER_BATCH,
): ClearingResult {
  if (orderCount < minOrders) {
    return { status: "rollover", reason: `only ${orderCount} orders; need ${minOrders} to reveal depth` };
  }
  if (D.length !== K || S.length !== K || ticks.length !== K) throw new Error("bad vector length");

  let best = -1;
  let bestV = 0n;
  for (let i = 0; i < K; i++) {
    const v = D[i]! < S[i]! ? D[i]! : S[i]!;
    if (v > bestV) {
      best = i;
      bestV = v;
    } else if (v === bestV && v > 0n && best >= 0) {
      const di = Math.abs(i - MID_TICK);
      const db = Math.abs(best - MID_TICK);
      if (di < db) best = i; // closer to the middle wins; equal distance keeps the lower tick
    }
  }

  const base = { status: "cleared" as const, D: [...D], S: [...S] };
  if (best < 0 || bestV === 0n) {
    return { ...base, iStar: -1, price: 0n, V: 0n, rB: 0n, rS: 0n, buyTotal: 0n, sellTotal: 0n, dust: 0n };
  }

  const Di = D[best]!;
  const Si = S[best]!;
  const rB = divRound(bestV * SCALE, Di);
  const rS = divRound(bestV * SCALE, Si);
  const buyTotal = Di * rB;
  const sellTotal = Si * rS;
  return {
    ...base,
    iStar: best,
    price: ticks[best]!,
    V: bestV,
    rB,
    rS,
    buyTotal,
    sellTotal,
    dust: buyTotal - sellTotal,
  };
}

/** Step 5, run by each node for each order it holds a share of. */
export function nodeFill(share: OrderShare, iStar: number, rB: bigint, rS: bigint): FillShare {
  if (iStar < 0) return { buyFill: 0n, sellFill: 0n };
  return {
    buyFill: scaleShare(share.D[iStar]!, rB),
    sellFill: scaleShare(share.S[iStar]!, rS),
  };
}
