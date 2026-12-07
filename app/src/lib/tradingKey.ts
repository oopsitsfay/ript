/**
 * The pseudonymous trading key. It owns the on-chain trading account and signs orders,
 * account reads and withdrawal requests, so trading needs no wallet pop-ups.
 *
 * It is derived from a wallet signature over a fixed message (ed25519 signatures are
 * deterministic), so the same wallet gets the same trading key on any device. The link
 * between wallet and trading key is known only to whoever holds the wallet. It is cached in
 * this browser's localStorage.
 */

import nacl from "tweetnacl";
import { Keypair } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";

const VERSION = "v1";
const storageKey = (wallet: string) => `ript:trading-key:${VERSION}:${wallet}`;

export const derivationMessage = (wallet: string): string =>
  `Ript trading key ${VERSION}\n\nwallet: ${wallet}\n\nSigning this creates your private Ript trading key. Only sign this on the Ript app.`;

export function loadTradingKey(wallet: string): Keypair | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(storageKey(wallet));
  if (!raw) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
  } catch {
    return null;
  }
}

export async function deriveTradingKey(wallet: string, signMessage: (m: Uint8Array) => Promise<Uint8Array>): Promise<Keypair> {
  const sig = await signMessage(new TextEncoder().encode(derivationMessage(wallet)));
  const seed = sha256(sig);
  const kp = Keypair.fromSecretKey(nacl.sign.keyPair.fromSeed(seed).secretKey);
  window.localStorage.setItem(storageKey(wallet), JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

export function forgetTradingKey(wallet: string): void {
  window.localStorage.removeItem(storageKey(wallet));
}
