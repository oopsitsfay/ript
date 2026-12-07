# Status

_Last updated: 2026-12-07 (Phase 2)_

## Works

- **Phase 1: `packages/shares`.** 32 tests passing (`pnpm test`):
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

## Not started

- Phase 3: sequencer and 3 nodes, `scripts/demo-bots.ts`
- Phase 4: Next.js app
- Phase 5: Helius Rings deposit (fallback: public deposit, labelled)
- Phase 6: Arcium liquidation (fallback: single-node check behind a flag, labelled)
- Phase 7: TEE node on Phala (optional)
- Phase 8: README, demo script, polish

## Next

Phase 3: sequencer and 3 nodes, then the demo bots.
