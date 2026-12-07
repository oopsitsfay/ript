/**
 * 3-party additive secret sharing.
 *
 * split(x) = [s_a, s_b, s_c] with s_a, s_b uniform and s_c = x - s_a - s_b (mod p).
 * Any two shares are jointly uniform, so privacy holds while at least one of the
 * three nodes is honest. Shares support only linear operations: adding shares,
 * and multiplying a share by a PUBLIC scalar. Never divide a share.
 */

import { add, encode, mod, mul, randomFieldElement, sub, decode } from "./field.js";

export const NODE_IDS = ["a", "b", "c"] as const;
export type NodeId = (typeof NODE_IDS)[number];
export const NUM_NODES = NODE_IDS.length;

export type Shares = [bigint, bigint, bigint];
export type Vector = bigint[];

/** Split a signed integer into 3 additive shares. */
export function split(x: bigint): Shares {
  const sa = randomFieldElement();
  const sb = randomFieldElement();
  const sc = sub(sub(encode(x), sa), sb);
  return [sa, sb, sc];
}

/** Reconstruct a signed integer from its 3 shares. */
export function reconstruct(shares: readonly bigint[]): bigint {
  if (shares.length !== NUM_NODES) throw new Error(`expected ${NUM_NODES} shares`);
  return decode(shares.reduce((acc, s) => add(acc, s), 0n));
}

/** Split each entry of a vector. Returns one vector per node. */
export function splitVector(xs: readonly bigint[]): [Vector, Vector, Vector] {
  const out: [Vector, Vector, Vector] = [[], [], []];
  for (const x of xs) {
    const [a, b, c] = split(x);
    out[0].push(a);
    out[1].push(b);
    out[2].push(c);
  }
  return out;
}

export function reconstructVector(vs: readonly (readonly bigint[])[]): bigint[] {
  if (vs.length !== NUM_NODES) throw new Error(`expected ${NUM_NODES} vectors`);
  const n = vs[0]!.length;
  for (const v of vs) if (v.length !== n) throw new Error("vector length mismatch");
  return Array.from({ length: n }, (_, i) => reconstruct(vs.map((v) => v[i]!)));
}

/** Element-wise sum of vectors (field). Works on shares or on public values. */
export function addVectors(vs: readonly (readonly bigint[])[], length?: number): Vector {
  const n = length ?? vs[0]?.length ?? 0;
  const out: Vector = new Array<bigint>(n).fill(0n);
  for (const v of vs) {
    if (v.length !== n) throw new Error("vector length mismatch");
    for (let i = 0; i < n; i++) out[i] = add(out[i]!, v[i]!);
  }
  return out;
}

/** Multiply a share by a public signed scalar. */
export const scaleShare = (share: bigint, publicScalar: bigint): bigint =>
  mul(share, mod(publicScalar));

export const nodeIndex = (id: NodeId): number => NODE_IDS.indexOf(id);
