import { describe, expect, it } from "vitest";
import nacl from "tweetnacl";
import {
  base58Encode,
  buildAccountRequests,
  buildGrid,
  buildSignedOrder,
  buildWithdrawRequest,
  canonicalJson,
  clearBatch,
  combineNodeSums,
  emptyPosition,
  applyFill,
  nodeFill,
  nodeSum,
  openOrderShare,
  openAccountShares,
  seal,
  verifyAccountRequest,
  verifySignedOrder,
  verifyWithdrawRequest,
  type AccountShares,
  type PositionShare,
} from "../src/index.js";

const NODES = ["a", "b", "c"] as const;
const boxes = NODES.map(() => nacl.box.keyPair());
const P0 = 150_000_000n;
const ticks = buildGrid(P0);

function trader() {
  const kp = nacl.sign.keyPair();
  return { secret: kp.secretKey, account: base58Encode(kp.publicKey) };
}

describe("trader helpers end to end", () => {
  it("orders round-trip through 3 nodes; positions come back only to the trader", () => {
    const A = trader();
    const B = trader();
    const C = trader();
    const orders = [
      buildSignedOrder(A.secret, A.account, { batchId: 7, ticks }, { side: "buy", size: 100n, limit: null }, boxes.map((b) => b.publicKey)),
      buildSignedOrder(B.secret, B.account, { batchId: 7, ticks }, { side: "sell", size: 100n, limit: null }, boxes.map((b) => b.publicKey)),
      buildSignedOrder(C.secret, C.account, { batchId: 7, ticks }, { side: "buy", size: 50n, limit: ticks[0]! - 1n }, boxes.map((b) => b.publicKey)),
    ];
    for (const o of orders) expect(verifySignedOrder(o)).toBeNull();

    // Each node opens only its own share.
    const nodeShares = NODES.map((_, j) => orders.map((o) => openOrderShare(boxes[j]!.secretKey, o.sealed[j]!)));
    expect(() => openOrderShare(boxes[1]!.secretKey, orders[0]!.sealed[0]!)).toThrow();

    const totals = combineNodeSums(nodeShares.map((s) => nodeSum(s)));
    const r = clearBatch(totals.D, totals.S, ticks, 3);
    if (r.status !== "cleared") throw new Error("expected clear");
    expect(r.V).toBe(100n);

    const accounts = [A, B, C];
    const positions = NODES.map((_, j) =>
      accounts.map((_, i) => applyFill(emptyPosition(), nodeFill(nodeShares[j]![i]!, r.iStar, r.rB, r.rS), r.price)),
    );

    const read = (who: (typeof accounts)[number], i: number) => {
      const { replySecret, requests } = buildAccountRequests(who.secret, who.account);
      const answers = requests.map((req, j) => {
        expect(verifyAccountRequest(req, NODES[j]!)).toBeNull();
        const p: PositionShare = positions[j]![i]!;
        const body: AccountShares = { account: who.account, node: NODES[j]!, pos: p.pos.toString(), cost: p.cost.toString(), lastBatch: 7, ts: Date.now() };
        return seal(Buffer.from(req.request.replyKey, "base64"), new TextEncoder().encode(canonicalJson(body)));
      });
      return openAccountShares(replySecret, who.account, answers);
    };
    const a = read(A, 0);
    const b = read(B, 1);
    const c = read(C, 2);
    expect(a.pos).toBe(100n * 1_000_000n);
    expect(b.pos).toBe(-a.pos);
    expect(c.pos).toBe(0n);
    expect(a.cost).toBe(-b.cost);
  });

  it("withdraw requests are signed by the account", () => {
    const A = trader();
    const w = buildWithdrawRequest(A.secret, A.account, 5_000_000n, 0n);
    expect(verifyWithdrawRequest(w)).toBeNull();
    const forged = { ...w, request: { ...w.request, amount: "6000000" } };
    expect(verifyWithdrawRequest(forged)).not.toBeNull();
  });
});
