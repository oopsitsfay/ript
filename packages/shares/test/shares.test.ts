import { describe, expect, it } from "vitest";
import {
  P,
  HALF_P,
  encode,
  decode,
  mod,
  randomFieldElement,
  toBytes,
  fromBytes,
  split,
  reconstruct,
  splitVector,
  reconstructVector,
  buildGrid,
  encodeOrder,
  splitOrder,
  K,
  MID_TICK,
  nodeSum,
  combineNodeSums,
  clearBatch,
  nodeFill,
  emptyPosition,
  applyFill,
  applyFunding,
  pnlShare,
  equityShare,
  reconstructPosition,
  isLiquidatable,
  isLiquidatableFromShares,
  describePosition,
  fundingRatePpm,
  generateBoxKeyPair,
  sealOrderShare,
  openOrderShare,
  generateSignKeyPair,
  signMessage,
  verifyMessage,
  SCALE,
  COST_SCALE,
  RAW_PER_MICRO_USD,
  usdToMicro,
  solToLots,
  maxOrderLots,
  type Order,
  type OrderShare,
  type PositionShare,
} from "../src/index.js";

const P0 = usdToMicro(100); // $100.00
const ticks = buildGrid(P0);

describe("field", () => {
  it("encodes and decodes signed values", () => {
    for (const x of [0n, 1n, -1n, 123456789n, -987654321n, HALF_P, -HALF_P]) {
      expect(decode(encode(x))).toBe(x);
    }
  });
  it("rejects values outside the signed range", () => {
    expect(() => encode(HALF_P + 1n)).toThrow(RangeError);
    expect(() => encode(-HALF_P - 1n)).toThrow(RangeError);
  });
  it("samples random elements in [0, p)", () => {
    for (let i = 0; i < 1000; i++) {
      const x = randomFieldElement();
      expect(x >= 0n && x < P).toBe(true);
    }
  });
  it("round-trips 16-byte encoding", () => {
    for (const x of [0n, 1n, P - 1n, randomFieldElement()]) expect(fromBytes(toBytes(x))).toBe(x);
    expect(() => fromBytes(toBytes(0n).fill(0xff))).toThrow();
  });
});

describe("sharing", () => {
  it("split / reconstruct round-trips, including negatives", () => {
    for (const x of [0n, 42n, -42n, 10n ** 30n, -(10n ** 30n)]) {
      const s = split(x);
      expect(s).toHaveLength(3);
      expect(reconstruct(s)).toBe(x);
    }
  });
  it("splitting the same value twice gives different shares", () => {
    const a = split(7n);
    const b = split(7n);
    expect(a[0]).not.toBe(b[0]);
    expect(a[2]).not.toBe(b[2]);
  });
  it("any two shares are not enough (they sum to noise, not x)", () => {
    const x = 5000n;
    const [a, b] = split(x);
    expect(decode(mod(a + b))).not.toBe(x);
  });
  it("vectors round-trip", () => {
    const xs = [1n, 0n, -3n, 99n];
    expect(reconstructVector(splitVector(xs))).toEqual(xs);
  });
});

describe("grid and order encoding", () => {
  it("builds 41 ticks at ±2% in 0.1% steps", () => {
    expect(ticks).toHaveLength(K);
    expect(ticks[MID_TICK]).toBe(P0);
    expect(ticks[0]).toBe(usdToMicro(98));
    expect(ticks[40]).toBe(usdToMicro(102));
    expect(ticks[21]).toBe(usdToMicro(100.1));
  });

  it("buy limit fills demand at and below the limit; supply is all zero", () => {
    const { D, S } = encodeOrder({ side: "buy", size: 10n, limit: usdToMicro(100.5) }, ticks);
    D.forEach((d, i) => expect(d).toBe(i <= 25 ? 10n : 0n));
    expect(S.every((s) => s === 0n)).toBe(true);
  });

  it("sell limit fills supply at and above the limit; demand is all zero", () => {
    const { D, S } = encodeOrder({ side: "sell", size: 8n, limit: usdToMicro(99.8) }, ticks);
    S.forEach((s, i) => expect(s).toBe(i >= 18 ? 8n : 0n));
    expect(D.every((d) => d === 0n)).toBe(true);
  });

  it("market orders span the whole grid", () => {
    expect(encodeOrder({ side: "buy", size: 3n, limit: null }, ticks).D.every((d) => d === 3n)).toBe(true);
    expect(encodeOrder({ side: "sell", size: 3n, limit: null }, ticks).S.every((s) => s === 3n)).toBe(true);
  });

  it("rejects bad orders", () => {
    expect(() => encodeOrder({ side: "buy", size: 0n, limit: null }, ticks)).toThrow();
    expect(() => encodeOrder({ side: "sell", size: 1n, limit: -1n }, ticks)).toThrow();
  });

  it("hides the side: every node gets two full, noise-like vectors", () => {
    const buy = splitOrder(encodeOrder({ side: "buy", size: 10n, limit: null }, ticks));
    const sell = splitOrder(encodeOrder({ side: "sell", size: 10n, limit: null }, ticks));
    for (const share of [...buy, ...sell]) {
      expect(share.D).toHaveLength(K);
      expect(share.S).toHaveLength(K);
      // shares of the all-zero vector are random too: no zeros, all distinct
      expect(share.D.some((x) => x === 0n)).toBe(false);
      expect(share.S.some((x) => x === 0n)).toBe(false);
      expect(new Set(share.S).size).toBe(K);
      expect(new Set(share.D).size).toBe(K);
    }
    // structure only reappears with all three shares
    expect(reconstructVector(buy.map((s) => s.S)).every((x) => x === 0n)).toBe(true);
    expect(reconstructVector(sell.map((s) => s.D)).every((x) => x === 0n)).toBe(true);
  });

  it("clamps size by public collateral and max 10x leverage", () => {
    // $100 collateral at $100/SOL, 10x → 10 SOL = 1000 lots; 50x is clamped to 10x
    expect(maxOrderLots(usdToMicro(100), P0, 10n)).toBe(1000n);
    expect(maxOrderLots(usdToMicro(100), P0, 50n)).toBe(1000n);
    expect(maxOrderLots(usdToMicro(100), P0, 2n)).toBe(200n);
  });
});

/* ---------- a reusable in-process batch: browser → 3 nodes → sequencer → nodes ---------- */

interface SimResult {
  result: ReturnType<typeof clearBatch>;
  /** per order, per node fill shares */
  fills: { buyFill: bigint; sellFill: bigint }[][];
}

function runBatch(orders: Order[], minOrders = 3): SimResult {
  const perOrderShares = orders.map((o) => splitOrder(encodeOrder(o, ticks)));
  const byNode: OrderShare[][] = [0, 1, 2].map((j) => perOrderShares.map((s) => s[j]!));
  const sums = byNode.map((shares) => nodeSum(shares));
  const { D, S } = combineNodeSums(sums);
  const result = clearBatch(D, S, ticks, orders.length, minOrders);
  if (result.status !== "cleared") return { result, fills: [] };
  const fills = perOrderShares.map((shares) => shares.map((s) => nodeFill(s, result.iStar, result.rB, result.rS)));
  return { result, fills };
}

const fillOf = (f: { buyFill: bigint; sellFill: bigint }[]) => ({
  buy: reconstruct(f.map((x) => x.buyFill)),
  sell: reconstruct(f.map((x) => x.sellFill)),
});

describe("batch clearing", () => {
  // Hand-made book around $100:
  //   buy 10 @ 100.50 (ticks 0..25), buy 5 @ 99.50 (ticks 0..15)
  //   sell 8 @ 99.80 (ticks 18..40), sell 6 @ 100.30 (ticks 23..40)
  //   D: 15 (i≤15), 10 (16..25), 0 (>25)    S: 0 (<18), 8 (18..22), 14 (≥23)
  //   min(D,S) peaks at 10 on ticks 23..25 → tie-break to the one closest to mid: 23 ($100.30)
  const book: Order[] = [
    { side: "buy", size: 10n, limit: usdToMicro(100.5) },
    { side: "buy", size: 5n, limit: usdToMicro(99.5) },
    { side: "sell", size: 8n, limit: usdToMicro(99.8) },
    { side: "sell", size: 6n, limit: usdToMicro(100.3) },
  ];

  it("reveals only aggregate depth and finds the right clearing tick", () => {
    const { result } = runBatch(book);
    if (result.status !== "cleared") throw new Error("expected cleared");
    expect(result.D[15]).toBe(15n);
    expect(result.D[20]).toBe(10n);
    expect(result.S[20]).toBe(8n);
    expect(result.S[30]).toBe(14n);
    expect(result.iStar).toBe(23);
    expect(result.price).toBe(usdToMicro(100.3));
    expect(result.V).toBe(10n);
    expect(result.rB).toBe(SCALE); // buyer side fully filled
    expect(result.rS).toBe(714286n); // 10/14 rounded
  });

  it("fills each order pro rata; non-crossing orders fill 0 with no comparisons", () => {
    const { result, fills } = runBatch(book);
    if (result.status !== "cleared") throw new Error("expected cleared");
    const f = fills.map(fillOf);
    expect(f[0]).toEqual({ buy: 10n * SCALE, sell: 0n });
    expect(f[1]).toEqual({ buy: 0n, sell: 0n }); // limit 99.50 < 100.30
    expect(f[2]).toEqual({ buy: 0n, sell: 8n * 714286n });
    expect(f[3]).toEqual({ buy: 0n, sell: 6n * 714286n });
  });

  it("fills sum to V within dust, and dust is public and small", () => {
    const { result, fills } = runBatch(book);
    if (result.status !== "cleared") throw new Error("expected cleared");
    const f = fills.map(fillOf);
    const buys = f.reduce((a, x) => a + x.buy, 0n);
    const sells = f.reduce((a, x) => a + x.sell, 0n);
    expect(buys).toBe(result.buyTotal);
    expect(sells).toBe(result.sellTotal);
    expect(buys - sells).toBe(result.dust);
    const vScaled = result.V * SCALE;
    expect(buys - vScaled <= BigInt(book.length) && vScaled - buys <= BigInt(book.length)).toBe(true);
    expect(sells - vScaled <= BigInt(book.length) && vScaled - sells <= BigInt(book.length)).toBe(true);
    expect(result.dust).toBe(-4n);
  });

  it("returns no trade when the book does not cross", () => {
    const { result } = runBatch([
      { side: "buy", size: 5n, limit: usdToMicro(99) },
      { side: "sell", size: 5n, limit: usdToMicro(101) },
      { side: "buy", size: 1n, limit: usdToMicro(98.5) },
    ]);
    if (result.status !== "cleared") throw new Error("expected cleared");
    expect(result.iStar).toBe(-1);
    expect(result.V).toBe(0n);
  });

  it("rolls the batch over when there are too few orders to reveal depth", () => {
    const { result } = runBatch([
      { side: "buy", size: 5n, limit: null },
      { side: "sell", size: 5n, limit: null },
    ]);
    expect(result.status).toBe("rollover");
  });

  it("market vs market clears at the middle tick (the reference price)", () => {
    const { result } = runBatch(
      [
        { side: "buy", size: 10n, limit: null },
        { side: "sell", size: 10n, limit: null },
      ],
      2,
    );
    if (result.status !== "cleared") throw new Error("expected cleared");
    expect(result.iStar).toBe(MID_TICK);
    expect(result.price).toBe(P0);
  });

  it("rejects malformed (negative) aggregate depth", () => {
    const bad = { D: new Array<bigint>(K).fill(mod(-1n)), S: new Array<bigint>(K).fill(0n) };
    const zero = { D: new Array<bigint>(K).fill(0n), S: new Array<bigint>(K).fill(0n) };
    expect(() => combineNodeSums([bad, zero, zero])).toThrow(/negative/);
  });
});

/* ---------- positions held only as shares ---------- */

function applyBatchToPositions(
  positions: PositionShare[][],
  fills: { buyFill: bigint; sellFill: bigint }[][],
  price: bigint,
): PositionShare[][] {
  return positions.map((nodeShares, acct) => nodeShares.map((s, j) => applyFill(s, fills[acct]![j]!, price)));
}

describe("positions, PnL, funding, liquidation", () => {
  const fresh = (): PositionShare[] => [emptyPosition(), emptyPosition(), emptyPosition()];

  it("two traders crossing end up equal and opposite", () => {
    const { result, fills } = runBatch(
      [
        { side: "buy", size: solToLots(1), limit: null },
        { side: "sell", size: solToLots(1), limit: null },
      ],
      2,
    );
    if (result.status !== "cleared") throw new Error("expected cleared");
    const pos = applyBatchToPositions([fresh(), fresh()], fills, result.price);
    const a = reconstructPosition(pos[0]!);
    const b = reconstructPosition(pos[1]!);
    expect(a.pos).toBe(100n * SCALE);
    expect(b.pos).toBe(-100n * SCALE);
    expect(a.cost).toBe(-b.cost);
    expect(describePosition(a.pos, a.cost, P0, usdToMicro(50)).entryUsd).toBe(100);
    expect(describePosition(b.pos, b.cost, P0, usdToMicro(50)).side).toBe("short");
  });

  it("PnL computed per node on shares matches plaintext PnL", () => {
    const { result, fills } = runBatch(
      [
        { side: "buy", size: solToLots(2), limit: null },
        { side: "sell", size: solToLots(2), limit: null },
      ],
      2,
    );
    if (result.status !== "cleared") throw new Error("expected cleared");
    const pos = applyBatchToPositions([fresh(), fresh()], fills, result.price);
    const mark = usdToMicro(103);
    const longPnl = reconstruct(pos[0]!.map((s) => pnlShare(s, mark)));
    const shortPnl = reconstruct(pos[1]!.map((s) => pnlShare(s, mark)));
    // 2 SOL × $3 = $6
    expect(longPnl).toBe(usdToMicro(6) * RAW_PER_MICRO_USD);
    expect(shortPnl).toBe(-usdToMicro(6) * RAW_PER_MICRO_USD);

    const coll = usdToMicro(20);
    const eq = reconstruct(pos[0]!.map((s, j) => equityShare(s, mark, coll, j)));
    expect(eq).toBe(usdToMicro(26) * RAW_PER_MICRO_USD);
  });

  it("funding: longs pay when the batch price trades above oracle", () => {
    const f = fundingRatePpm(usdToMicro(100.05), usdToMicro(100)); // +0.05%
    expect(f).toBe(500n);
    expect(fundingRatePpm(usdToMicro(120), usdToMicro(100))).toBe(1000n); // capped at 0.1%
    expect(fundingRatePpm(usdToMicro(80), usdToMicro(100))).toBe(-1000n);

    const { result, fills } = runBatch(
      [
        { side: "buy", size: solToLots(1), limit: null },
        { side: "sell", size: solToLots(1), limit: null },
      ],
      2,
    );
    if (result.status !== "cleared") throw new Error("expected cleared");
    let pos = applyBatchToPositions([fresh(), fresh()], fills, result.price);
    pos = pos.map((ns) => ns.map((s) => applyFunding(s, 1000n, P0)));
    const long = reconstructPosition(pos[0]!);
    const short = reconstructPosition(pos[1]!);
    // 0.1% of $100 notional = $0.10
    expect(describePosition(long.pos, long.cost, P0, 0n).pnlUsd).toBeCloseTo(-0.1, 9);
    expect(describePosition(short.pos, short.cost, P0, 0n).pnlUsd).toBeCloseTo(0.1, 9);
  });

  it("liquidation rule: long 1 SOL @ $100 with $10 collateral liquidates below ~$94.74", () => {
    const pos = 100n * SCALE;
    const cost = 100n * SCALE * P0 * COST_SCALE;
    const coll = usdToMicro(10);
    expect(isLiquidatable(pos, cost, usdToMicro(94.8), coll)).toBe(false);
    expect(isLiquidatable(pos, cost, usdToMicro(94.7), coll)).toBe(true);
    expect(describePosition(pos, cost, P0, coll).liquidationUsd).toBeCloseTo(94.736842, 5);
  });

  it("liquidation rule: short 1 SOL @ $100 with $10 collateral liquidates above ~$104.76", () => {
    const pos = -100n * SCALE;
    const cost = -100n * SCALE * P0 * COST_SCALE;
    const coll = usdToMicro(10);
    expect(isLiquidatable(pos, cost, usdToMicro(104.7), coll)).toBe(false);
    expect(isLiquidatable(pos, cost, usdToMicro(104.8), coll)).toBe(true);
    expect(describePosition(pos, cost, P0, coll).liquidationUsd).toBeCloseTo(104.761905, 5);
  });

  it("flat accounts are never liquidated", () => {
    expect(isLiquidatable(0n, 0n, usdToMicro(1), 0n)).toBe(false);
  });

  it("the share-based check (Arcium circuit logic) agrees with the plaintext check", () => {
    const pos = 100n * SCALE;
    const cost = 100n * SCALE * P0 * COST_SCALE;
    const shares: PositionShare[] = [0, 1, 2].map(() => emptyPosition());
    const ps = split(pos);
    const cs = split(cost);
    shares.forEach((s, j) => {
      s.pos = ps[j]!;
      s.cost = cs[j]!;
    });
    for (const m of [90, 94.7, 94.8, 100, 110]) {
      const mark = usdToMicro(m);
      expect(isLiquidatableFromShares(shares, mark, usdToMicro(10))).toBe(isLiquidatable(pos, cost, mark, usdToMicro(10)));
    }
  });
});

describe("transport crypto", () => {
  it("only the addressed node can open its order share", () => {
    const nodes = [generateBoxKeyPair(), generateBoxKeyPair(), generateBoxKeyPair()];
    const shares = splitOrder(encodeOrder({ side: "sell", size: 42n, limit: usdToMicro(100.1) }, ticks));
    const sealed = shares.map((s, j) => sealOrderShare(nodes[j]!.publicKey, s));
    sealed.forEach((c, j) => expect(openOrderShare(nodes[j]!.secretKey, c)).toEqual(shares[j]));
    expect(() => openOrderShare(nodes[1]!.secretKey, sealed[0]!)).toThrow(/decryption failed/);
  });

  it("signs and verifies canonical messages, bigints included", () => {
    const kp = generateSignKeyPair();
    const msg = { batchId: 7n, seq: 3, hash: "ab", nested: { z: 1, a: [1n, 2n] } };
    const sig = signMessage(kp.secretKey, msg);
    expect(verifyMessage(kp.publicKey, { nested: { a: [1n, 2n], z: 1 }, hash: "ab", seq: 3, batchId: 7n }, sig)).toBe(true);
    expect(verifyMessage(kp.publicKey, { ...msg, seq: 4 }, sig)).toBe(false);
    expect(verifyMessage(generateSignKeyPair().publicKey, msg, sig)).toBe(false);
  });
});

describe("end to end: browser → encrypted shares → 3 nodes → sequencer → positions", () => {
  it("runs several batches; positions net to zero with the backstop; no server sees an order", () => {
    const nodeKeys = [generateBoxKeyPair(), generateBoxKeyPair(), generateBoxKeyPair()];
    const accounts = ["alice", "bob", "carol", "dave"];
    const positions = new Map(accounts.map((a) => [a, [emptyPosition(), emptyPosition(), emptyPosition()]]));
    let backstopPos = 0n;

    const batches: { acct: string; order: Order }[][] = [
      [
        { acct: "alice", order: { side: "buy", size: 150n, limit: usdToMicro(100.4) } },
        { acct: "bob", order: { side: "sell", size: 100n, limit: usdToMicro(99.9) } },
        { acct: "carol", order: { side: "sell", size: 70n, limit: usdToMicro(100.2) } },
        { acct: "dave", order: { side: "buy", size: 20n, limit: usdToMicro(99) } },
      ],
      [
        { acct: "alice", order: { side: "sell", size: 50n, limit: null } },
        { acct: "dave", order: { side: "buy", size: 33n, limit: null } },
        { acct: "bob", order: { side: "buy", size: 17n, limit: usdToMicro(100.5) } },
      ],
    ];

    for (const batch of batches) {
      // browser: encode, split, encrypt one share per node
      const envelopes = batch.map(({ acct, order }) => ({
        acct,
        sealed: splitOrder(encodeOrder(order, ticks)).map((s, j) => sealOrderShare(nodeKeys[j]!.publicKey, s)),
      }));
      // each node decrypts only its own shares
      const nodeShares = [0, 1, 2].map((j) => envelopes.map((e) => openOrderShare(nodeKeys[j]!.secretKey, e.sealed[j]!)));
      // nodes sum, sequencer combines and clears on aggregates only
      const { D, S } = combineNodeSums(nodeShares.map((s) => nodeSum(s)));
      const r = clearBatch(D, S, ticks, batch.length);
      if (r.status !== "cleared") throw new Error("expected cleared");
      // nodes apply fills to their own position shares
      envelopes.forEach((e, k) => {
        const ps = positions.get(e.acct)!;
        for (let j = 0; j < 3; j++) ps[j] = applyFill(ps[j]!, nodeFill(nodeShares[j]![k]!, r.iStar, r.rB, r.rS), r.price);
      });
      backstopPos -= r.dust;
    }

    const net = accounts.reduce((acc, a) => acc + reconstructPosition(positions.get(a)!).pos, 0n);
    expect(net + backstopPos).toBe(0n);
    // alice bought in batch 1 and sold 50 lots at market in batch 2
    const alice = reconstructPosition(positions.get("alice")!);
    expect(alice.pos > 0n).toBe(true);
  });
});
