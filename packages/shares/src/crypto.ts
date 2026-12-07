/**
 * Transport crypto (tweetnacl):
 *  - X25519 + XSalsa20-Poly1305 "box" to encrypt each node's order share to that node only.
 *    Each order uses a fresh ephemeral sender key, so ciphertexts are unlinkable to the trader.
 *  - ed25519 signatures for receipts, account requests and node-signed equity shares.
 */

import nacl from "tweetnacl";
import { fromBytes, toBytes } from "./field.js";
import { K, type OrderShare } from "./order.js";

const FE = 16; // bytes per field element

/* ---------- base64 (works in Node and browsers) ---------- */

export function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/* ---------- order share (de)serialisation: D[0..K) || S[0..K), 16 bytes each ---------- */

export const ORDER_SHARE_BYTES = 2 * K * FE;

export function serializeOrderShare(share: OrderShare): Uint8Array {
  if (share.D.length !== K || share.S.length !== K) throw new Error("bad share length");
  const out = new Uint8Array(ORDER_SHARE_BYTES);
  [...share.D, ...share.S].forEach((x, i) => out.set(toBytes(x), i * FE));
  return out;
}

export function deserializeOrderShare(bytes: Uint8Array): OrderShare {
  if (bytes.length !== ORDER_SHARE_BYTES) throw new Error("bad share byte length");
  const vals = Array.from({ length: 2 * K }, (_, i) => fromBytes(bytes.subarray(i * FE, (i + 1) * FE)));
  return { D: vals.slice(0, K), S: vals.slice(K) };
}

/* ---------- sealed box to a node ---------- */

export interface Sealed {
  /** sender's ephemeral X25519 public key */
  epk: string;
  nonce: string;
  ct: string;
}

export interface BoxKeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export const generateBoxKeyPair = (): BoxKeyPair => nacl.box.keyPair();
export const boxKeyPairFromSecret = (secret: Uint8Array): BoxKeyPair => nacl.box.keyPair.fromSecretKey(secret);

export function seal(recipientPublicKey: Uint8Array, plaintext: Uint8Array): Sealed {
  const eph = nacl.box.keyPair();
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  const ct = nacl.box(plaintext, nonce, recipientPublicKey, eph.secretKey);
  return { epk: toB64(eph.publicKey), nonce: toB64(nonce), ct: toB64(ct) };
}

export function open(recipientSecretKey: Uint8Array, sealed: Sealed): Uint8Array {
  const pt = nacl.box.open(fromB64(sealed.ct), fromB64(sealed.nonce), fromB64(sealed.epk), recipientSecretKey);
  if (!pt) throw new Error("decryption failed: share not addressed to this node or tampered");
  return pt;
}

export const sealOrderShare = (nodePublicKey: Uint8Array, share: OrderShare): Sealed =>
  seal(nodePublicKey, serializeOrderShare(share));

export const openOrderShare = (nodeSecretKey: Uint8Array, sealed: Sealed): OrderShare =>
  deserializeOrderShare(open(nodeSecretKey, sealed));

/* ---------- ed25519 signatures over canonical JSON ---------- */

export interface SignKeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export const generateSignKeyPair = (): SignKeyPair => nacl.sign.keyPair();
export const signKeyPairFromSeed = (seed: Uint8Array): SignKeyPair => nacl.sign.keyPair.fromSeed(seed);

/** Deterministic JSON: sorted keys, bigints as decimal strings. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v instanceof Uint8Array) return toB64(v);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

export function signMessage(secretKey: Uint8Array, message: unknown): string {
  return toB64(nacl.sign.detached(utf8(canonicalJson(message)), secretKey));
}

export function verifyMessage(publicKey: Uint8Array, message: unknown, signature: string): boolean {
  try {
    return nacl.sign.detached.verify(utf8(canonicalJson(message)), fromB64(signature), publicKey);
  } catch {
    return false;
  }
}
