# Ript: private perps on Solana

**You can't hunt what you can't see.**

Ript is a SOL-PERP exchange where no server sees your side, size, PnL or liquidation price. Your browser splits every order into 3 random shares, one per node; a batch auction clears one fair price every second; and a liquidation becomes public only as "this account, this batch": never a size or a price.

**▶ Live on devnet: [ript-tan.vercel.app](https://ript-tan.vercel.app)** · trading terminal: [/trade](https://ript-tan.vercel.app/trade/) · backend status: [ript-backend.onrender.com/state](https://ript-backend.onrender.com/state)

Built for the Solana Foundation Perps & Prediction Markets Hackathon (submissions close Tue 8 Dec 2026, 4:00pm ET). Build brief: [`docs/BUILD_PROMPT.md`](docs/BUILD_PROMPT.md).

![Ript landing page](docs/ript-landing.png)

![Ript trading terminal](docs/ript-app.png)

<p align="center"><img src="docs/ript-mobile.png" alt="Ript on a phone" width="300"></p>

## Try it in 2 minutes

1. Open [the terminal](https://ript-tan.vercel.app/trade/) and connect Phantom, Solflare or Backpack, set to **devnet**.
2. Sign one message to create your **trading key** (a pseudonymous account; no transaction).
3. Tap **Get 1,000 test USDC**, then **Public deposit** (one wallet transaction; needs a little devnet SOL for fees, from [faucet.solana.com](https://faucet.solana.com)).
4. Pick Long or Short, margin and leverage, and submit. You get a signed receipt at once; the order fills in the next one-second batch against the demo market maker.
5. Your position, entry, PnL and liquidation price appear under **Position**: rebuilt in your tab from 3 encrypted node answers. Open **Privacy inspector** to see what each node actually holds (random noise).
6. **Withdraw to wallet** when you're done.

## What's hidden, and from whom

| | Public / chain | Sequencer | Any one node | You |
|---|---|---|---|---|
| Your side, size, limit | no | no | no (random share) | yes |
| Your position, entry, PnL, liquidation price | no | no ¹ | no (random share) ² | yes |
| Clearing price and total volume per batch | yes | yes | yes | yes |
| Depth per tick (only batches with ≥ 3 orders) | yes | yes | yes | yes |
| Deposits, withdrawals, deposited collateral (not PnL) | yes ³ | yes | yes | yes |
| "Account X was liquidated in batch N" | yes | yes | yes | yes |

¹ Except the withdrawing account, at withdrawal time (margin-check fallback). ² Except node a during the liquidation check (fallback). Arcium MPC replaces both. ³ Wallet → trading key is visible until anonymous Rings: see [below](#why-deposits-are-still-public).

## How it works

One market: SOL-PERP. The goal: nobody sees a trader's side, size, leverage, entry, PnL or liquidation price: not the operator, not any single server, not the chain. Trading meets it today. Two labelled fallbacks do not yet: the liquidation check (node a sees positions) and the withdrawal check (the sequencer sees the withdrawing account's position). Arcium MPC replaces both.

| Layer | Tool | What it hides |
|---|---|---|
| Money in/out | Public deposit today. Roadmap: Helius anonymous (Custom) Rings | Nothing yet: wallet → trading key is visible on chain. See [Rings](#why-deposits-are-still-public) |
| Orders and positions | Browser splits every order into 3 random additive shares, one per node | Side, size, limit, position, PnL. No single node can see any of these |
| Liquidations | Today: check on node a (labelled fallback). Roadmap: Arcium MPC | Your liquidation price, from the public and the sequencer: only a yes/no per account leaves the check. Node a does see positions in the fallback. See [Liquidations](#liquidations) |

Matching is a frequent batch auction on a 41-tick grid (±2% around the oracle). It needs only addition on shares, so the nodes never talk to each other and no single process ever holds a plaintext order.

## Repo layout

```
packages/shares/      field maths, sharing, order encoding, clearing, positions, crypto  ✅ done, tested
programs/ript_vault/  Anchor program (vault, deposits, withdrawals, batch commits)       ✅ done, tested
packages/vault-client/ typed TS client for the program + integration tests                ✅ done, tested
services/node/        one codebase, run 3x with NODE_ID=a|b|c                            ✅ done, tested
services/sequencer/   receipts, batch clock, clearing, on-chain commits                  ✅ done, tested
arcium/liquidation/   Arcis circuit for the liquidation check                            ⏳ roadmap (fallback runs on node a)
app/                  Next.js landing page + trading terminal (static export)            ✅ done, tested, live
scripts/              chain setup, wallet funding, smoke test, demo bots, market maker   ✅
deploy/               all-in-one container start script for Render                       ✅
```

See [STATUS.md](STATUS.md) for what works and what's next, and [DECISIONS.md](DECISIONS.md) for design choices.

## Prerequisites

- Node 20+ and pnpm 10
- Rust (stable), Solana CLI 4.x (`sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"`)
- Anchor CLI 1.2.2 (`cargo install anchor-cli --version 1.2.2 --locked`)

## Build and test

```bash
pnpm install
pnpm build:program        # anchor build + copy the IDL into packages/vault-client
pnpm build                # compile the TS packages
pnpm test                 # 46 maths/protocol tests + 23 program tests (starts its own solana-test-validator)
```

## Deploy the vault (devnet)

All secrets live in `keys/`, which is gitignored. Back it up: it holds the deployer (program upgrade authority and mock USDC mint authority), the program id keypair, the settlement authority and the 3 node keys.

```bash
# 1. fund the deployer, keys/deployer.json (~2 SOL: about 0.7 SOL program rent, plus a temporary buffer of the same size)
solana address -k keys/deployer.json

# 2. deploy, then create the mock USDC mint and initialise the vault (idempotent)
pnpm chain:deploy
pnpm chain:setup          # writes deployments/devnet.json

# 3. prove deposit, withdraw and commit_batch work on chain
pnpm chain:smoke

# give any wallet mock USDC (and optionally SOL from the deployer)
pnpm chain:fund <wallet> 1000 0.05
```

Set `RIPT_CLUSTER=localnet` to run the same commands against a local `solana-test-validator`.

## Run the off-chain services

```bash
# 3 share nodes + sequencer + demo market maker + the app (reads deployments/<cluster>.json and keys/)
RIPT_CLUSTER=devnet docker compose up --build        # app on :3000, sequencer on :8080

# or without Docker, one terminal each
NODE_ID=a pnpm --filter @ript/node start
NODE_ID=b pnpm --filter @ript/node start
NODE_ID=c pnpm --filter @ript/node start
FAUCET=1 pnpm --filter @ript/sequencer start
pnpm mm                                             # demo market maker (liquidity every batch)
pnpm --filter @ript/app dev                         # landing on :3000, terminal on :3000/trade/ (NEXT_PUBLIC_SEQUENCER_URL, NEXT_PUBLIC_RPC_URL)

# 2 traders cross, positions are equal and opposite, node views are noise, withdrawals are margin-checked
# (run it without the market maker: it checks exact fills)
pnpm demo:bots

# a 7.5x long is liquidated after a price move: only "account X, batch N" becomes public
# (needs the sequencer's ADMIN_TOKEN; also without the market maker)
ADMIN_TOKEN=… pnpm demo:liquidation
```

Sequencer settings (env): `ORACLE_SOURCE=pyth|fixed` (default: pyth on devnet, fixed on localnet), `FIXED_PRICE_USD`, `BATCH_MS` (1000), `MIN_ORDERS` (3), `FUNDING_EVERY` (10), `COMMIT_EVERY` (10), `LIQ_EVERY` (5; 0 = off), `NODE_URLS`, `ADMIN_TOKEN` (enables `POST /admin/price`), `RPC_URL` (use your own devnet RPC; the public one rate-limits).

## Hosting

The live demo runs the whole backend (3 nodes, sequencer, market maker) in one Docker container on Render (`render.yaml`, `deploy/start-all.sh`) with keys as Render Secret Files and state on a persistent disk. The app is a static export on Vercel. Step by step: [docs/DEPLOY.md](docs/DEPLOY.md).

## Liquidations

Every `LIQ_EVERY` batches the sequencer asks for a liquidation check of every account that has traded:

1. Nodes b and c each sign their shares of those accounts and seal them to node a's key (read from chain). The sequencer relays the ciphertext but cannot read it.
2. Node a checks both signatures against the node keys on chain, checks all three nodes are at the same batch, rebuilds each position, applies the rule (equity < 5% of position value at the mark) and returns one signed yes/no per account. Positions are not logged or stored.
3. For each yes, all 3 nodes move the position to an insurance account at the public mark. This is linear on shares, so the nodes learn nothing new, and the account's flat position is re-randomised with a sharing of zero so it still looks like noise. The sequencer then calls `record_liquidation` on chain: trading account and batch id only.

**This is a hackathon fallback for Arcium, and it is weaker:** node a sees every checked position at check time. The build brief's "sequencer submits a market order closing the position" is not possible here, because the sequencer would need the size; the insurance takeover needs no one to see it. With Arcium, step 2 becomes an MPC computation over the same shares (Arcis circuit `check_liquidation`, revealing only the bit) and no single party sees a position.

## Why deposits are still public

The plan was to deposit through Helius Solana Privacy Rings so the trading key is not linked to your wallet. The ring anyone can use today (the permissionless Default Ring) is *confidential*, not anonymous: Helius's docs list sender and recipient as public, and hide only asset and amount inside the ring. Routing wallet → ring → trading key would still show "wallet paid trading key" on chain, so it would not unlink anything, and Ript does not claim privacy it does not have. Sender and recipient are hidden only in anonymous Custom Rings, which need access from Helius and are still in audit. Until then the deposit is public and labelled as such in the app.

## Known limitations

These are hackathon simplifications. Ript never claims something is private when it isn't.

- **Order vectors are not proven well-formed.** A malicious client could send bad shares. Roadmap: ZK range proofs. Mitigation now: the client clamps size to public collateral × 10x, over-leveraged accounts are liquidated at the next check, and a batch whose aggregate depth comes out negative is rejected.
- **Aggregate depth per tick is public after each batch.** In a thin batch one order could be guessed, so depth is only revealed when a batch has at least 3 orders. Otherwise the batch rolls over.
- **Nodes are trusted for correctness, not for privacy.** Privacy holds if at least one of the 3 nodes is honest. Correctness does not: any one node can corrupt sums or fills. Roadmap: authenticated (MAC'd) shares, or moving clearing into Arcium.
- **The liquidation check runs on node a (fallback for Arcium).** Node a sees the positions it checks. See [Liquidations](#liquidations).
- **No liquidation penalty and an unfunded insurance account.** A liquidated position moves to the insurance account at the mark; its PnL afterwards is the operator's. The liquidated trader keeps their remaining equity.
- **The sequencer holds the withdrawal settlement key.** Until Arcium runs the margin check, the sequencer checks a withdrawal by rebuilding that one account's position from 3 node-signed shares, so it sees that account's position at withdrawal time. Trading itself never reveals a position to any server.
- **Collateral per pseudonymous account is visible to nodes.**
- **One operator runs all 3 nodes in the demo.** Production runs them on different operators and TEE vendors.

## Roadmap

1. **Arcium MPC** for the liquidation check and the withdrawal margin check, replacing both labelled fallbacks, so no single party ever sees a position.
2. **Independent node operators in TEEs** (e.g. Phala), one per vendor, instead of one operator running all 3 nodes.
3. **Unlinked deposits** through Helius anonymous Custom Rings, once they are out of audit.
4. **Proofs of well-formed orders** (ZK range proofs) and **authenticated shares** (MACs), so a bad client or a faulty node can't corrupt a batch.
5. More markets on the same batch engine.
