# Status

_Last updated: 2026-12-07 (Phase 4)_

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

- **Phase 4: the app (`app/`, Next.js 16 + wallet adapter + Tailwind 4, static export).** The full trade loop passes in a real browser (Playwright, `app/e2e/trade-loop.mjs`, 2 wallets) on localnet, against the Docker images, and on devnet with the live Pyth price:
  - connect a wallet → sign one message to create the pseudonymous trading key → test-USDC faucet → public deposit (one wallet-signed transaction) → long / short with an instant signed receipt (verified in the browser against the on-chain settlement key) → batch clears → position, entry, PnL, equity and liquidation price rebuilt in the browser from 3 sealed node answers → withdraw to the wallet (and an over-withdrawal refused).
  - Devnet run: A long and B short 8.06 SOL each against the demo market maker, at $62.17 / $61.80 (±0.3% spread around Pyth); B withdrew 50 USDC; A's 499 USDC withdrawal was refused for margin.
  - Panels: trade, my position, signed receipts (with "what the sequencer received": ciphertext only), public batch feed with depth chart, live node view, private vs public badges and the list of hackathon simplifications.
  - `scripts/mm-bot.ts` (`pnpm mm`): demo market maker quoting from 3 accounts every batch, so every batch meets the 3-order minimum and a single user's order fills.
  - Sequencer `POST /faucet` (`FAUCET=1`): 1,000 mock USDC (and a little SOL if needed) per wallet per 10 min.
  - `docker compose up` now also runs the market maker and serves the app on :3000.

- **Phase 5: Helius Rings → labelled fallback.** The free permissionless Default Ring is confidential, not anonymous: sender and recipient stay public, so it cannot unlink the wallet from the trading key (see README, "Why deposits are still public"). Deposits stay public and are labelled in the app; anonymous Custom Rings are on the roadmap.

- **Phase 6: liquidations, labelled single-node fallback (Arcium on roadmap).** `pnpm demo:liquidation` passes on localnet:
  - a fresh trader deposits 20 USDC and goes long 1 SOL at $150 (liquidation price $136.84, known only to the trader and the demo script);
  - mark $138.84: not liquidated; mark $134.84: liquidated at the next check. Nodes b and c sealed their shares to node a, which answered yes for that account only (the short on the other side was not liquidated);
  - all 3 nodes moved the position to the insurance account at the mark; the trader reads its own position as flat; node views are still all noise (`pnpm demo:bots` re-run on the same stack);
  - `record_liquidation` landed on chain with only (trading account, batch id); `/liquidations` and the app's Liquidations panel show account, batch, mark and the transaction.

- **Phase 8 (in progress): design, hosting, polish.**
  - New design: landing page at `/` (pitch, the problem, how it works, private vs public, live network stats, a live view of node a's memory, honest roadmap) and a trading terminal at `/trade` (market bar, live price chart with batch clearing prints and a depth view, order panel with live order status and estimated liquidation price, guided 4-step onboarding, tabs for position, orders, batches, liquidations and a privacy inspector). Responsive down to phones.
  - Sequencer `GET /marks`: last 2 hours of mark prices, so the chart is filled on load.
  - The browser e2e (`app/e2e/trade-loop.mjs`) passes against the new UI.
  - Hosting: `render.yaml` + `deploy/start-all.sh` run the 3 nodes, the sequencer and the market maker in one container on Render; the app goes on Vercel. Steps in `docs/DEPLOY.md`.
  - Live: app https://ript-tan.vercel.app (Vercel, static export, preset Other), backend https://ript-backend.onrender.com (Render Blueprint, Starter plan, public devnet RPC).
  - Floating frosted-glass nav on the landing page and terminal; background overscans the viewport so mobile toolbars never show a seam; backdrop blur fixed for Chrome/Android.
  - README polished: live links, 2-minute walkthrough, who-sees-what table, hosting, roadmap.
  - Phase 7 (TEE on Phala) skipped: optional, needs a paid Phala account, little to show. On the roadmap.

## Not started

- Arcium MPC for the liquidation and withdrawal checks (needs the Arcium toolchain; see DECISIONS 42)
- Phase 7: TEE node on Phala (optional, roadmap)
- Phase 8 remainder: demo script/video

## Known gaps (labelled in the app)

- Withdrawal margin check reconstructs the withdrawing account's position in the sequencer.
- Liquidation check reconstructs positions on node a.

- The public devnet RPC rate-limits (HTTP 429) when many clients share one IP. Set `RPC_URL` (services) and `NEXT_PUBLIC_RPC_URL` (app) to a private RPC such as Helius for the demo.
- Orders are immediate-or-cancel per batch: unfilled size is cancelled at the batch's end (the receipt says how much filled).

## Next

Arcium liquidation circuit if the toolchain install is approved; otherwise Phase 8 (polish, demo script, hosting).
