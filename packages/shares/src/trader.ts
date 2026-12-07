/**
 * Trader-side helpers (browser and bots): build a sealed, signed order; ask each node for
 * its share of the account; open and add the answers. Everything secret stays here.
 */

import nacl from "tweetnacl";
import { encodeOrder, splitOrder, type Order } from "./order.js";
import { fromB64, open, sealOrderShare, signMessage, toB64, type Sealed } from "./crypto.js";
import { NODE_IDS } from "./sharing.js";
import { mod } from "./field.js";
import { reconstructPosition } from "./position.js";
import {
  DOMAIN,
  signOrder,
  type AccountRequest,
  type AccountShares,
  type SignedAccountRequest,
  type SignedOrder,
  type SignedWithdrawRequest,
  type WithdrawRequest,
} from "./protocol.js";

/** Encode, split into 3 shares, seal each to its node, sign the envelope. */
export function buildSignedOrder(
  tradingSecretKey: Uint8Array,
  account: string,
  batch: { batchId: number; ticks: readonly bigint[] },
  order: Order,
  nodeBoxKeys: readonly Uint8Array[],
): SignedOrder {
  if (nodeBoxKeys.length !== 3) throw new Error("need 3 node box keys");
  const shares = splitOrder(encodeOrder(order, batch.ticks));
  const sealed = shares.map((s, j) => sealOrderShare(nodeBoxKeys[j]!, s)) as [Sealed, Sealed, Sealed];
  const clientNonce = toB64(nacl.randomBytes(16));
  return signOrder(tradingSecretKey, account, batch.batchId, sealed, clientNonce);
}

/** One request per node; each answer is sealed to a fresh reply key only the trader holds. */
export function buildAccountRequests(
  tradingSecretKey: Uint8Array,
  account: string,
  now = Date.now(),
): { replySecret: Uint8Array; requests: SignedAccountRequest[] } {
  const reply = nacl.box.keyPair();
  const requests = NODE_IDS.map((node) => {
    const request: AccountRequest = { domain: DOMAIN.accountRequest, account, node, replyKey: toB64(reply.publicKey), ts: now };
    return { request, signature: signMessage(tradingSecretKey, request) };
  });
  return { replySecret: reply.secretKey, requests };
}

/** Open the 3 sealed answers and add them: the trader's position, seen only here. */
export function openAccountShares(
  replySecret: Uint8Array,
  account: string,
  sealed: readonly Sealed[],
): { pos: bigint; cost: bigint; lastBatch: number[]; shares: AccountShares[] } {
  if (sealed.length !== 3) throw new Error("need 3 answers");
  const shares = sealed.map((s) => JSON.parse(new TextDecoder().decode(open(replySecret, s))) as AccountShares);
  shares.forEach((s, j) => {
    if (s.account !== account) throw new Error("answer for another account");
    if (s.node !== NODE_IDS[j]) throw new Error("answer from the wrong node");
  });
  const { pos, cost } = reconstructPosition(shares.map((s) => ({ pos: mod(BigInt(s.pos)), cost: mod(BigInt(s.cost)) })));
  return { pos, cost, lastBatch: shares.map((s) => s.lastBatch), shares };
}

export function buildWithdrawRequest(
  tradingSecretKey: Uint8Array,
  account: string,
  amount: bigint,
  nonce: bigint,
  now = Date.now(),
): SignedWithdrawRequest {
  const request: WithdrawRequest = { domain: DOMAIN.withdrawRequest, account, amount: amount.toString(), nonce: nonce.toString(), ts: now };
  return { request, signature: signMessage(tradingSecretKey, request) };
}

export const boxKeysFromB64 = (keys: readonly string[]): Uint8Array[] => keys.map(fromB64);

