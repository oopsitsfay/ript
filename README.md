# Ript: private perps on Solana

**Every privacy perp hides one layer. Ript hides all three:** Helius Rings unlinks your money, split-order nodes hide your trades from every server, and Arcium checks liquidations without ever seeing your position. A batch auction every second gives one fair price and kills front-running.

**You can't hunt what you can't see.**

Built for the Solana Foundation Perps & Prediction Markets Hackathon (submissions close Tue 8 Dec 2026, 4:00pm ET). The full build brief is in [`docs/BUILD_PROMPT.md`](docs/BUILD_PROMPT.md).

## How it works

One market: SOL-PERP. Nobody sees a trader's side, size, leverage, entry, PnL or liquidation price: not the operator, not any single server, not the chain.

| Layer | Tool | What it hides |
|---|---|---|
| Money in/out | Helius Solana Privacy Rings | The link between your public wallet and your trading account |
| Orders and positions | Browser splits every order into 3 random additive shares, one per node | Side, size, limit, position, PnL. No single node can see any of these |
| Liquidations | Arcium MPC | Your liquidation price. Only a yes/no is ever revealed |

Matching is a frequent batch auction on a 41-tick grid (±2% around the oracle). It needs only addition on shares, so the nodes never talk to each other and no single process ever holds a plaintext order.

## Repo layout

```
packages/shares/      field maths, sharing, order encoding, clearing, positions, crypto  ✅ done, tested
programs/ript_vault/  Anchor program (vault, deposits, withdrawals, batch commits)       ⏳
services/node/        one codebase, run 3x with NODE_ID=a|b|c                            ⏳
services/sequencer/   receipts, batch clock, clearing, on-chain commits                  ⏳
arcium/liquidation/   Arcis circuit for the liquidation check                            ⏳
app/                  Next.js trading UI                                                 ⏳
scripts/              mint setup, wallet funding, demo bots, price mover                 ⏳
```

See [STATUS.md](STATUS.md) for what works and what's next, and [DECISIONS.md](DECISIONS.md) for design choices.

## Run the tests

```bash
pnpm install
pnpm test
```

## Known limitations

These are hackathon simplifications. Ript never claims something is private when it isn't.

- **Order vectors are not proven well-formed.** A malicious client could send bad shares. Roadmap: ZK range proofs. Mitigation now: the client clamps size to public collateral × 10x, over-leveraged accounts are liquidated at the next check, and a batch whose aggregate depth comes out negative is rejected.
- **Aggregate depth per tick is public after each batch.** In a thin batch one order could be guessed, so depth is only revealed when a batch has at least 3 orders. Otherwise the batch rolls over.
- **Nodes are trusted for correctness, not for privacy.** Privacy holds if at least one of the 3 nodes is honest. Correctness does not: any one node can corrupt sums or fills. Roadmap: authenticated (MAC'd) shares, or moving clearing into Arcium.
- **The sequencer holds the withdrawal settlement key** and signs only after all 3 nodes sign matching equity shares.
- **Collateral per pseudonymous account is visible to nodes.**
- **One operator runs all 3 nodes in the demo.** Production runs them on different operators and TEE vendors.
