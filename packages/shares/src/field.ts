/**
 * Prime field arithmetic over p = 2^127 - 1 (a Mersenne prime).
 *
 * Signed integers are encoded as x mod p. On decode, values above p/2 are
 * read as negative. Every quantity Ript stores in shares (lots, costs, PnL)
 * stays far below p/2 ≈ 8.5e37, so fixed-point products never wrap.
 */

export const P: bigint = (1n << 127n) - 1n;
export const HALF_P: bigint = P >> 1n;

/** Reduce any bigint (including negatives) into [0, p). */
export function mod(x: bigint): bigint {
  const r = x % P;
  return r < 0n ? r + P : r;
}

export const add = (a: bigint, b: bigint): bigint => mod(a + b);
export const sub = (a: bigint, b: bigint): bigint => mod(a - b);
export const mul = (a: bigint, b: bigint): bigint => mod(a * b);
export const neg = (a: bigint): bigint => mod(-a);

/** Encode a signed integer into the field. Throws if it would not decode back. */
export function encode(x: bigint): bigint {
  if (x > HALF_P || x < -HALF_P) {
    throw new RangeError(`value ${x} out of signed field range`);
  }
  return mod(x);
}

/** Decode a field element to a signed integer: values above p/2 are negative. */
export function decode(x: bigint): bigint {
  const r = mod(x);
  return r > HALF_P ? r - P : r;
}

function getCrypto(): Crypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || typeof c.getRandomValues !== "function") {
    throw new Error("crypto.getRandomValues is not available in this runtime");
  }
  return c;
}

/** Uniformly random field element in [0, p), by rejection sampling 127-bit values. */
export function randomFieldElement(): bigint {
  const c = getCrypto();
  const buf = new Uint8Array(16);
  for (;;) {
    c.getRandomValues(buf);
    buf[0]! &= 0x7f; // keep 127 bits
    let x = 0n;
    for (const byte of buf) x = (x << 8n) | BigInt(byte);
    if (x < P) return x; // rejects only x == p, probability 2^-127
  }
}

/** Fixed-width 16-byte big-endian serialisation of a field element. */
export function toBytes(x: bigint): Uint8Array {
  let v = mod(x);
  const out = new Uint8Array(16);
  for (let i = 15; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function fromBytes(bytes: Uint8Array): bigint {
  if (bytes.length !== 16) throw new RangeError("field element must be 16 bytes");
  let x = 0n;
  for (const byte of bytes) x = (x << 8n) | BigInt(byte);
  if (x >= P) throw new RangeError("bytes do not encode a canonical field element");
  return x;
}
