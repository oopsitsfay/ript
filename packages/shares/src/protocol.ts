/**
 * Wire protocol shared by the browser, the sequencer and the 3 nodes.
 *
 * Every message that changes state is signed:
 *  - order envelopes and account requests by the trader's pseudonymous trading key
 *    (a Solana ed25519 keypair; its base58 address is the account id);
 *  - control calls (sum, apply, funding, risk shares) by the settlement authority (sequencer);
 *  - risk shares returned for withdrawals by each node's ed25519 key.
 * Signatures are ed25519 over canonical JSON with a domain tag, so a signature for one
 * message type can never be replayed as another.
 */

import { sha256 } from "@noble/hashes/sha2.js";
import { canonicalJson, fromB64, signMessage, verifyMessage, type Sealed } from "./crypto.js";

/* ------------------------------- encodings ------------------------------- */

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)]! + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const ch of s) {
    const v = B58.indexOf(ch);
    if (v < 0) throw new Error(`invalid base58 character "${ch}"`);
    n = n * 58n + BigInt(v);
  }
  const body: number[] = [];
  while (n > 0n) {
    body.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...body]);
}

/** Decode a base58 Solana address to its 32-byte ed25519 public key. */
export function accountKey(account: string): Uint8Array {
  const k = base58Decode(account);
  if (k.length !== 32) throw new Error("account must be a 32-byte base58 public key");
  return k;
}

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export const sha256Hex = (data: Uint8Array | string): string =>
  toHex(sha256(typeof data === "string" ? new TextEncoder().encode(data) : data));

/** Hash of one sealed share as it travels on the wire. */
export const sealedHash = (s: Sealed): string => sha256Hex(canonicalJson(s));

/* ------------------------------ domains ------------------------------ */

export const DOMAIN = {
  order: "ript:order:v1",
  accountRequest: "ript:account-request:v1",
  withdrawRequest: "ript:withdraw-request:v1",
  control: "ript:control:v1",
  riskShare: "ript:risk-share:v1",
  receipt: "ript:receipt:v1",
  liqBundle: "ript:liq-bundle:v1",
  liqResult: "ript:liq-result:v1",
} as const;

/** How far a signed request's timestamp may be from the verifier's clock. */
export const MAX_CLOCK_SKEW_MS = 60_000;

export const isFresh = (ts: number, now = Date.now()): boolean =>
  Number.isFinite(ts) && Math.abs(now - ts) <= MAX_CLOCK_SKEW_MS;

/* ------------------------------- orders ------------------------------- */

export interface OrderEnvelope {
  domain: typeof DOMAIN.order;
  /** trading key (base58) */
  account: string;
  batchId: number;
  /** sealedHash of the share for node a, b, c */
  shareHashes: [string, string, string];
  /** random hex, makes two identical orders distinct */
  clientNonce: string;
}

export interface SignedOrder {
  envelope: OrderEnvelope;
  /** base64 ed25519 signature by the trading key over canonicalJson(envelope) */
  signature: string;
  sealed: [Sealed, Sealed, Sealed];
}

/** What a node receives: the envelope, its own sealed share, and the account signature. */
export interface NodeOrder {
  envelope: OrderEnvelope;
  signature: string;
  sealed: Sealed;
}

export const orderId = (env: OrderEnvelope): string => sha256Hex(canonicalJson(env));

export function buildOrderEnvelope(account: string, batchId: number, sealed: [Sealed, Sealed, Sealed], clientNonce: string): OrderEnvelope {
  return {
    domain: DOMAIN.order,
    account,
    batchId,
    shareHashes: [sealedHash(sealed[0]), sealedHash(sealed[1]), sealedHash(sealed[2])],
    clientNonce,
  };
}

export function signOrder(tradingSecretKey: Uint8Array, account: string, batchId: number, sealed: [Sealed, Sealed, Sealed], clientNonce: string): SignedOrder {
  const envelope = buildOrderEnvelope(account, batchId, sealed, clientNonce);
  return { envelope, signature: signMessage(tradingSecretKey, envelope), sealed };
}

/** Full check (sequencer): signature, domain, and that the hashes match the 3 sealed shares. */
export function verifySignedOrder(o: SignedOrder): string | null {
  if (o.envelope?.domain !== DOMAIN.order) return "bad domain";
  if (!Array.isArray(o.sealed) || o.sealed.length !== 3) return "expected 3 sealed shares";
  for (let j = 0; j < 3; j++) if (sealedHash(o.sealed[j]!) !== o.envelope.shareHashes[j]) return `share ${j} hash mismatch`;
  let key: Uint8Array;
  try {
    key = accountKey(o.envelope.account);
  } catch (e) {
    return (e as Error).message;
  }
  return verifyMessage(key, o.envelope, o.signature) ? null : "bad account signature";
}

/** Node-side check: signature and that this node's sealed share is the one the trader signed. */
export function verifyNodeOrder(o: NodeOrder, nodeIndex: number): string | null {
  if (o.envelope?.domain !== DOMAIN.order) return "bad domain";
  if (sealedHash(o.sealed) !== o.envelope.shareHashes[nodeIndex]) return "share hash mismatch";
  let key: Uint8Array;
  try {
    key = accountKey(o.envelope.account);
  } catch (e) {
    return (e as Error).message;
  }
  return verifyMessage(key, o.envelope, o.signature) ? null : "bad account signature";
}

/** sha256 over the 3 ciphertext hashes: the "sha256(ciphertexts)" in a receipt. */
export const ciphertextsHash = (env: OrderEnvelope): string => sha256Hex(env.shareHashes.join(""));

export interface Receipt {
  domain: typeof DOMAIN.receipt;
  batchId: number;
  orderId: string;
  ciphertextsHash: string;
  seq: number;
  ts: number;
}

/* --------------------------- account requests --------------------------- */

/** Trader → node: "send me my shares, encrypted to this key". */
export interface AccountRequest {
  domain: typeof DOMAIN.accountRequest;
  account: string;
  node: "a" | "b" | "c";
  /** base64 X25519 public key the node encrypts its answer to */
  replyKey: string;
  ts: number;
}

export interface SignedAccountRequest {
  request: AccountRequest;
  signature: string;
}

/** Decrypted body of a node's answer to an account request. Shares as decimal strings. */
export interface AccountShares {
  account: string;
  node: "a" | "b" | "c";
  pos: string;
  cost: string;
  /** last batch applied to this node's state */
  lastBatch: number;
  ts: number;
}

export function verifyAccountRequest(r: SignedAccountRequest, node: "a" | "b" | "c", now = Date.now()): string | null {
  if (r.request?.domain !== DOMAIN.accountRequest) return "bad domain";
  if (r.request.node !== node) return "request is for another node";
  if (!isFresh(r.request.ts, now)) return "stale request";
  if (fromB64(r.request.replyKey).length !== 32) return "bad reply key";
  let key: Uint8Array;
  try {
    key = accountKey(r.request.account);
  } catch (e) {
    return (e as Error).message;
  }
  return verifyMessage(key, r.request, r.signature) ? null : "bad account signature";
}

/* -------------------------- withdrawal requests -------------------------- */

export interface WithdrawRequest {
  domain: typeof DOMAIN.withdrawRequest;
  account: string;
  /** mint base units */
  amount: string;
  /** must equal the on-chain withdraw nonce */
  nonce: string;
  ts: number;
}

export interface SignedWithdrawRequest {
  request: WithdrawRequest;
  signature: string;
}

export function verifyWithdrawRequest(r: SignedWithdrawRequest, now = Date.now()): string | null {
  if (r.request?.domain !== DOMAIN.withdrawRequest) return "bad domain";
  if (!isFresh(r.request.ts, now)) return "stale request";
  if (!/^[0-9]+$/.test(r.request.amount) || BigInt(r.request.amount) <= 0n) return "bad amount";
  if (!/^[0-9]+$/.test(r.request.nonce)) return "bad nonce";
  let key: Uint8Array;
  try {
    key = accountKey(r.request.account);
  } catch (e) {
    return (e as Error).message;
  }
  return verifyMessage(key, r.request, r.signature) ? null : "bad account signature";
}

/* ---------------------------- control calls ---------------------------- */

export type ControlAction = "sum" | "apply" | "funding" | "risk-shares" | "liq-shares" | "liq-check" | "liquidate";

export interface Control<T = unknown> {
  domain: typeof DOMAIN.control;
  action: ControlAction;
  /** target node */
  node: "a" | "b" | "c";
  body: T;
  ts: number;
}

export interface SignedControl<T = unknown> {
  control: Control<T>;
  signature: string;
}

export function signControl<T>(settlementSecretKey: Uint8Array, node: "a" | "b" | "c", action: ControlAction, body: T): SignedControl<T> {
  const control: Control<T> = { domain: DOMAIN.control, action, node, body, ts: Date.now() };
  return { control, signature: signMessage(settlementSecretKey, control) };
}

export function verifyControl(
  c: SignedControl,
  settlementPublicKey: Uint8Array,
  node: "a" | "b" | "c",
  action: ControlAction,
  now = Date.now(),
): string | null {
  if (c.control?.domain !== DOMAIN.control) return "bad domain";
  if (c.control.node !== node) return "control is for another node";
  if (c.control.action !== action) return "wrong action";
  if (!isFresh(c.control.ts, now)) return "stale control";
  return verifyMessage(settlementPublicKey, c.control, c.signature) ? null : "bad sequencer signature";
}

export interface SumBody {
  batchId: number;
  orderIds: string[];
}

export interface ApplyBody {
  batchId: number;
  orderIds: string[];
  iStar: number;
  rB: string;
  rS: string;
  price: string;
}

export interface FundingBody {
  fundingId: number;
  fundingPpm: string;
  mark: string;
}

export interface RiskSharesBody {
  account: string;
  purpose: "withdraw" | "liquidation";
  /** binds the answer to one request */
  requestId: string;
}

/* ------------------------------ risk shares ------------------------------ */

/** A node's signed share of an account's position, for a risk check. */
export interface RiskShare {
  domain: typeof DOMAIN.riskShare;
  node: "a" | "b" | "c";
  account: string;
  purpose: "withdraw" | "liquidation";
  requestId: string;
  pos: string;
  cost: string;
  lastBatch: number;
  ts: number;
}

export interface SignedRiskShare {
  share: RiskShare;
  signature: string;
}

export const signRiskShare = (nodeSecretKey: Uint8Array, share: RiskShare): SignedRiskShare => ({
  share,
  signature: signMessage(nodeSecretKey, share),
});

export function verifyRiskShare(s: SignedRiskShare, nodePublicKey: Uint8Array, node: "a" | "b" | "c", requestId: string): string | null {
  if (s.share?.domain !== DOMAIN.riskShare) return "bad domain";
  if (s.share.node !== node) return "share from wrong node";
  if (s.share.requestId !== requestId) return "share for another request";
  return verifyMessage(nodePublicKey, s.share, s.signature) ? null : "bad node signature";
}

/* ------------------------------ liquidations ------------------------------ */

/** Pseudo-account that takes over liquidated positions. Held as shares like any account. */
export const INSURANCE_ACCOUNT = "ript-insurance";

/** Ask a node for its shares of several accounts, sealed to the checker (node a in the fallback). */
export interface LiqSharesBody {
  checkId: string;
  accounts: string[];
}

/** What a node seals to the checker: its shares of the accounts, signed by the node. */
export interface LiqBundle {
  domain: typeof DOMAIN.liqBundle;
  node: "a" | "b" | "c";
  checkId: string;
  lastBatch: number;
  shares: { account: string; pos: string; cost: string }[];
}

export interface SignedLiqBundle {
  bundle: LiqBundle;
  signature: string;
}

/** Fallback check on node a: the other nodes' sealed bundles plus public mark and collateral. */
export interface LiqCheckBody {
  checkId: string;
  mark: string;
  accounts: { account: string; collateral: string }[];
  /** SignedLiqBundle JSON from nodes b and c, each sealed to node a's box key */
  sealed: { node: "b" | "c"; box: { epk: string; nonce: string; ct: string } }[];
}

/** The only thing the check reveals: one bit per account. */
export interface LiqResult {
  domain: typeof DOMAIN.liqResult;
  checker: string;
  checkId: string;
  mark: string;
  lastBatch: number;
  results: { account: string; liquidate: boolean }[];
}

export interface SignedLiqResult {
  result: LiqResult;
  signature: string;
}

export interface LiquidateBody {
  liquidationId: number;
  account: string;
  mark: string;
  /** this node's part of a random sharing of 0: the flat position stays random noise on each node */
  zeroMask: string;
}
