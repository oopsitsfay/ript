# Status

_Last updated: 2026-12-07_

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

## Stubbed or not started

- Phase 2: Anchor program `ript_vault` and setup scripts
- Phase 3: sequencer and 3 nodes, `scripts/demo-bots.ts`
- Phase 4: Next.js app
- Phase 5: Helius Rings deposit (fallback: public deposit, labelled)
- Phase 6: Arcium liquidation (fallback: single-node check behind a flag, labelled)
- Phase 7: TEE node on Phala (optional)
- Phase 8: README, demo script, polish

## Next

Phase 2 needs the Solana CLI, Anchor and a funded devnet keypair. These aren't installed in the cloud container this was built in. Phase 3 can start in parallel, because it only depends on `packages/shares`.
