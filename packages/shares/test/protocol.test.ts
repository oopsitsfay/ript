import { describe, expect, it } from "vitest";
import nacl from "tweetnacl";
import {
  base58Decode,
  base58Encode,
  buildGrid,
  canWithdraw,
  COST_SCALE,
  encodeOrder,
  generateBoxKeyPair,
  orderId,
  sealOrderShare,
  signControl,
  signMessage,
  signOrder,
  signRiskShare,
  splitOrder,
  toB64,
  toHex,
  usdToMicro,
  SCALE,
  verifyAccountRequest,
  verifyControl,
  verifyNodeOrder,
  verifyRiskShare,
  verifySignedOrder,
  verifyWithdrawRequest,
  DOMAIN,
  type AccountRequest,
  type NodeOrder,
  type RiskShare,
  type Sealed,
  type WithdrawRequest,
} from "../src/index.js";

const trader = nacl.sign.keyPair();
const account = base58Encode(trader.publicKey);
const nodes = [generateBoxKeyPair(), generateBoxKeyPair(), generateBoxKeyPair()];
const ticks = buildGrid(usdToMicro(100));

function sealedOrder(): [Sealed, Sealed, Sealed] {
  const shares = splitOrder(encodeOrder({ side: "buy", size: 5n, limit: null }, ticks));
  return [0, 1, 2].map((j) => sealOrderShare(nodes[j]!.publicKey, shares[j]!)) as [Sealed, Sealed, Sealed];
}

describe("base58", () => {
  it("matches known Solana addresses", () => {
    expect(toHex(base58Decode("11111111111111111111111111111111"))).toBe("00".repeat(32));
    expect(toHex(base58Decode("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"))).toBe(
      "06ddf6e1d765a193d9cbe146ceeb79ac1cb485ed5f5b37913a8cf5857eff00a9",
    );
    expect(base58Encode(new Uint8Array(32))).toBe("11111111111111111111111111111111");
  });
  it("round-trips random keys", () => {
    for (let i = 0; i < 50; i++) {
      const k = nacl.randomBytes(32);
      expect(base58Decode(base58Encode(k))).toEqual(k);
    }
  });
});

describe("orders", () => {
  it("a signed order verifies, and its id is stable", () => {
    const o = signOrder(trader.secretKey, account, 7, sealedOrder(), "aa");
    expect(verifySignedOrder(o)).toBeNull();
    expect(orderId(o.envelope)).toBe(orderId(JSON.parse(JSON.stringify(o.envelope))));
  });

  it("rejects a swapped share, another batch, or a forged signer", () => {
    const o = signOrder(trader.secretKey, account, 7, sealedOrder(), "aa");
    const other = sealedOrder();
    expect(verifySignedOrder({ ...o, sealed: [other[0], o.sealed[1], o.sealed[2]] })).toMatch(/hash mismatch/);
    expect(verifySignedOrder({ ...o, envelope: { ...o.envelope, batchId: 8 } })).toBe("bad account signature");
    const mallory = nacl.sign.keyPair();
    const forged = signOrder(mallory.secretKey, account, 7, o.sealed, "aa");
    expect(verifySignedOrder(forged)).toBe("bad account signature");
  });

  it("each node checks its own share against the signed hash", () => {
    const o = signOrder(trader.secretKey, account, 7, sealedOrder(), "aa");
    const forB: NodeOrder = { envelope: o.envelope, signature: o.signature, sealed: o.sealed[1] };
    expect(verifyNodeOrder(forB, 1)).toBeNull();
    expect(verifyNodeOrder(forB, 0)).toBe("share hash mismatch");
  });
});

describe("signed requests", () => {
  it("account requests: bound to one node, fresh, signed by the account", () => {
    const request: AccountRequest = { domain: DOMAIN.accountRequest, account, node: "a", replyKey: toB64(nacl.box.keyPair().publicKey), ts: Date.now() };
    const r = { request, signature: signMessage(trader.secretKey, request) };
    expect(verifyAccountRequest(r, "a")).toBeNull();
    expect(verifyAccountRequest(r, "b")).toMatch(/another node/);
    expect(verifyAccountRequest(r, "a", Date.now() + 120_000)).toBe("stale request");
    const forged = { request, signature: signMessage(nacl.sign.keyPair().secretKey, request) };
    expect(verifyAccountRequest(forged, "a")).toBe("bad account signature");
  });

  it("withdraw requests validate amount, nonce and signature", () => {
    const request: WithdrawRequest = { domain: DOMAIN.withdrawRequest, account, amount: "1000000", nonce: "0", ts: Date.now() };
    expect(verifyWithdrawRequest({ request, signature: signMessage(trader.secretKey, request) })).toBeNull();
    const zero = { ...request, amount: "0" };
    expect(verifyWithdrawRequest({ request: zero, signature: signMessage(trader.secretKey, zero) })).toBe("bad amount");
  });

  it("control calls: only the sequencer key, only for the named node and action", () => {
    const seq = nacl.sign.keyPair();
    const c = signControl(seq.secretKey, "b", "apply", { batchId: 3 });
    expect(verifyControl(c, seq.publicKey, "b", "apply")).toBeNull();
    expect(verifyControl(c, seq.publicKey, "a", "apply")).toMatch(/another node/);
    expect(verifyControl(c, seq.publicKey, "b", "funding")).toBe("wrong action");
    expect(verifyControl(c, nacl.sign.keyPair().publicKey, "b", "apply")).toBe("bad sequencer signature");
  });

  it("risk shares: signed by the node, bound to one request", () => {
    const nodeKey = nacl.sign.keyPair();
    const share: RiskShare = { domain: DOMAIN.riskShare, node: "c", account, purpose: "withdraw", requestId: "r1", pos: "1", cost: "2", lastBatch: 4, ts: Date.now() };
    const s = signRiskShare(nodeKey.secretKey, share);
    expect(verifyRiskShare(s, nodeKey.publicKey, "c", "r1")).toBeNull();
    expect(verifyRiskShare(s, nodeKey.publicKey, "c", "r2")).toMatch(/another request/);
    expect(verifyRiskShare(s, nodeKey.publicKey, "a", "r1")).toMatch(/wrong node/);
  });
});

describe("withdrawal rule", () => {
  // long 1 SOL @ $100, collateral $20: equity $20; initial margin at $100 = $10 (10x)
  const pos = 100n * SCALE;
  const cost = 100n * SCALE * usdToMicro(100) * COST_SCALE;
  const mark = usdToMicro(100);
  it("allows withdrawing down to initial margin, not below", () => {
    expect(canWithdraw(pos, cost, mark, usdToMicro(20), usdToMicro(10))).toBe(true);
    expect(canWithdraw(pos, cost, mark, usdToMicro(20), usdToMicro(10.01))).toBe(false);
  });
  it("flat accounts can withdraw their whole equity, including profit", () => {
    // closed a long with +$5 realised: pos 0, cost −$5 in raw units
    const realised = -5n * 1_000_000n * SCALE * COST_SCALE * 100n;
    expect(canWithdraw(0n, realised, mark, usdToMicro(20), usdToMicro(25))).toBe(true);
    expect(canWithdraw(0n, realised, mark, usdToMicro(20), usdToMicro(25.01))).toBe(false);
  });
  it("rejects zero", () => {
    expect(canWithdraw(0n, 0n, mark, usdToMicro(20), 0n)).toBe(false);
  });
});
