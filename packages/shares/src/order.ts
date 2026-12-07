/**
 * Price grid and order encoding (runs in the browser).
 *
 * Grid: K = 41 ticks around reference price P0, ±2% in 0.1% steps:
 *   tick_i = P0 × (1 + (i − 20) × 0.001)
 *
 * Every order is encoded as TWO vectors, demand D and supply S, one of them
 * all zeros, so the side is hidden once the vectors are split into shares.
 *   buy  limit L, size q:  D[i] = q if tick_i ≤ L else 0;  S = 0
 *   sell limit L, size q:  S[i] = q if tick_i ≥ L else 0;  D = 0
 *   market order: L = +∞ for buys, 0 for sells
 */

import { splitVector, type Vector } from "./sharing.js";
import { MAX_ORDER_LOTS } from "./units.js";

export const K = 41;
export const MID_TICK = 20;
/** Tick step as a fraction: 1 / TICK_DEN = 0.1%. */
export const TICK_DEN = 1000n;

export type Side = "buy" | "sell";

export interface Order {
  side: Side;
  /** size in lots (1 lot = 0.01 SOL) */
  size: bigint;
  /** limit price in micro-USD; null for a market order */
  limit: bigint | null;
}

export interface EncodedOrder {
  D: Vector;
  S: Vector;
}

/** One node's share of one order. */
export interface OrderShare {
  D: Vector;
  S: Vector;
}

/** Build the 41-tick grid (micro-USD) around reference price p0 (micro-USD). */
export function buildGrid(p0: bigint): bigint[] {
  if (p0 <= 0n) throw new RangeError("reference price must be positive");
  return Array.from({ length: K }, (_, i) => {
    const num = p0 * (TICK_DEN + BigInt(i - MID_TICK));
    return (num + TICK_DEN / 2n) / TICK_DEN; // round half up
  });
}

export function validateOrder(order: Order): void {
  if (order.side !== "buy" && order.side !== "sell") throw new Error("invalid side");
  if (order.size <= 0n) throw new RangeError("size must be positive");
  if (order.size > MAX_ORDER_LOTS) throw new RangeError("size above MAX_ORDER_LOTS");
  if (order.limit !== null && order.limit <= 0n) throw new RangeError("limit must be positive");
}

/** Encode an order onto the grid as plaintext demand/supply vectors. */
export function encodeOrder(order: Order, ticks: readonly bigint[]): EncodedOrder {
  validateOrder(order);
  const D: Vector = new Array<bigint>(ticks.length).fill(0n);
  const S: Vector = new Array<bigint>(ticks.length).fill(0n);
  ticks.forEach((tick, i) => {
    if (order.side === "buy") {
      if (order.limit === null || tick <= order.limit) D[i] = order.size;
    } else {
      if (order.limit === null || tick >= order.limit) S[i] = order.size;
    }
  });
  return { D, S };
}

/** Split an encoded order into one share per node (both vectors, always). */
export function splitOrder(enc: EncodedOrder): [OrderShare, OrderShare, OrderShare] {
  const [Da, Db, Dc] = splitVector(enc.D);
  const [Sa, Sb, Sc] = splitVector(enc.S);
  return [
    { D: Da, S: Sa },
    { D: Db, S: Sb },
    { D: Dc, S: Sc },
  ];
}
