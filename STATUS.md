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

- **Phase 2: `programs/ript_vault` and setup scripts.** Works on a local validator, not yet on devnet:
  - Anchor 1.2.2 program: `initialize`, `deposit`, `withdraw`, `commit_batch`, `record_liquidation`
  - withdrawals verify the settlement authority's Ed25519 signature on chain; nonces make each signature single-use
  - `packages/vault-client`: typed client and 23 integration tests on `solana-test-validator`, every rejection path checked for its exact error
  - `pnpm chain:deploy | chain:setup | chain:smoke | chain:fund` run end to end on localnet, including a real `anchor program deploy`

## Blocked

- **Devnet deploy needs ~2 SOL** on the deployer, `keys/deployer.json` (`5aWbResbKGbmxYSbyyqLhgd2461z4WkHYGdiYPJ4QuQ1`). The devnet faucet rate-limits the cloud container this was built in. Once funded: `pnpm chain:deploy && pnpm chain:setup && pnpm chain:smoke`.

## Not started

- Phase 3: sequencer and 3 nodes, `scripts/demo-bots.ts`
- Phase 4: Next.js app
- Phase 5: Helius Rings deposit (fallback: public deposit, labelled)
- Phase 6: Arcium liquidation (fallback: single-node check behind a flag, labelled)
- Phase 7: TEE node on Phala (optional)
- Phase 8: README, demo script, polish

## Next

Phase 3 (sequencer and 3 nodes). It needs `packages/shares` and `packages/vault-client`, and can run against localnet until devnet is funded.
