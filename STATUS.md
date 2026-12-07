# Status

_Last updated: 2026-12-07 (Phase 3)_

## Works

- **Phase 1: `packages/shares`.** 46 tests passing (`pnpm test`), including the Phase 3 wire protocol and trader helpers:
  - field maths mod 2^127 − 1, 3-party additive sharing
  - 41-tick grid, buy/sell/market order encoding with side hiding (both vectors, always)
  - batch clearing on aggregates: clearing tick, pro-rata ratios, public dust
  - per-node fill shares with no comparisons
  - position, cost, funding, PnL and equity on shares; browser-side position view with liquidation price
  - the liquidation rule (reference for the Arcium circuit and its fallback)
  - X25519 sealed boxes per node, ed25519 signatures over canonical JSON
  - an end-to-end test across 3 nodes: browser → encrypted shares → nodes → sequencer → positions net to zero

- **Phase 2: `programs/ript_vault` and setup scripts, live on devnet.**
  - program `AoE2yVweGZVrtsruwwYERS1hQscBsRCD7ZbMGAA121m4`; the on-chain bytes match the local build (sha256 `6043cd1e…`); IDL published on chain
  - mock USDC mint `AriEfJDLZU8iVC6tzBU62tzy4yRheL86xDQVPcYddkEt`; config and vault initialised; all addresses in `deployments/devnet.json`
  - `pnpm chain:smoke` passes on devnet: [deposit](https://explorer.solana.com/tx/5u9UpYEroXBokveNn8B3JxEzKGHBnnJtVKwwKGJFEaKsfGV8F3dGCP4XGBgXbFH8pW1fzw5oeNKdhSFeJG42urye?cluster=devnet), [withdraw](https://explorer.solana.com/tx/eiB6vM3yBJ6YdiakWieproPoYov7gzLQvHKdox6fVidSarbVbe1ruRNk4n6xGunpZCnTWG4KNSsVV3MV4FPLBDB?cluster=devnet), [commit_batch 0..9](https://explorer.solana.com/tx/3SAifrJMpwjzu9YjqF1EKTbW9mGCYkEMn6NYzWwYvVNyNor5DpC7EDoVa9yTgk41DiFyBva5Z3chwCchzmXRbRCN?cluster=devnet)
  - Anchor 1.2.2 program: `initialize`, `deposit`, `withdraw`, `commit_batch`, `record_liquidation`
  - `packages/vault-client`: typed client and 23 integration tests on `solana-test-validator`, every rejection path checked for its exact error

- **Phase 3: sequencer, 3 share nodes, demo bots.** `pnpm demo:bots` passes on localnet, on devnet with the live Pyth SOL/USD price, and against the Docker Compose stack:
  - `services/node` (run 3×, `NODE_ID=a|b|c`): opens only its own sealed share, sums over the exact order set the sequencer names, applies public clearing results and funding, answers account requests encrypted to the trader, signs risk shares. Checks its own keys against the ones registered on chain at startup, and accepts control calls only when signed by the on-chain settlement authority.
  - `services/sequencer`: 1 s batch clock, signed receipts, clearing on public aggregates, funding every 10 batches, backstop for rounding dust, contiguous `commit_batch` ranges, WebSocket feed, Pyth push-feed oracle (or a fixed price), crash recovery (batches open at a crash expire with no fills; ids are never reused).
  - Devnet run: batch 67 cleared 1 SOL at $62.2231 (Pyth). A +1 SOL, B −1 SOL, C (resting decoy bid) 0; every value each node held for that batch was 127-bit noise; B withdrew 10 USDC ([tx](https://explorer.solana.com/tx/5qf4gSELbDbS5p9YioP1vwxv9ynV8cFCskdVUS5tjyuYiP2YrhYfkcnJTCsv7WhPJRS4jXVGa7oqEE9UHs4pRWNa?cluster=devnet)); A's attempt to withdraw all its collateral was refused; batches 10..67 committed on chain ([tx](https://explorer.solana.com/tx/5BCUNwLUNCiXHevDWrFxAFv51z98KfXZwmG5F49npsw5VmZsVU49jC4qHEugx32rM9zGishyf5dHbrTDYdADfDoU?cluster=devnet)).
  - Localnet also checked: a second round on top of open positions, funding (mark overridden to $151 vs a $150 oracle: longs paid), and a `kill -9` of the sequencer mid-run (the open batch expired, commits resumed with a contiguous range).
  - `docker compose up` runs the 3 nodes and the sequencer from one image; keys are mounted read-only, never baked in.

## Not started

- Phase 4: Next.js app
- Phase 5: Helius Rings deposit (fallback: public deposit, labelled)
- Phase 6: Arcium liquidation (fallback: single-node check behind a flag, labelled)
- Phase 7: TEE node on Phala (optional)
- Phase 8: README, demo script, polish

## Known gaps in Phase 3 (by design, fixed later)

- Withdrawal margin check reconstructs the withdrawing account's position in the sequencer (labelled fallback). Phase 6 moves it into Arcium.
- No liquidations yet: the rule is implemented and tested in `packages/shares`; running it is Phase 6.

## Next

Phase 4: the Next.js app.
