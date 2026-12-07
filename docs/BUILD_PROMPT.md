Private perps on Solana: Helius Rings + split-order TEE nodes + Arcium

Solana Foundation Perps & Prediction Markets Hackathon \| Submissions close Tue 8 Dec 2026, 4:00pm ET (10:00pm Lagos) \| Name: **Ript** (identifiers: `ript`)

> *How to use: paste everything from "ROLE" to the end into Claude Code at the root of an empty repo. It is written as instructions to the agent.*

# ROLE

You are the lead engineer on a 36-hour hackathon build. Ship a **working demo on Solana devnet**, not a whitepaper. Judges want working demos and real user potential. When a choice is unclear, pick the simplest option that keeps the demo working, write it in DECISIONS.md, and keep going. Keep STATUS.md updated with what works, what is stubbed and what is next. Commit after every phase.

# 1. Product in one paragraph

Ript is a perpetual futures DEX for one market, SOL-PERP, where nobody can see a trader's side, size, leverage, entry price, PnL or liquidation price. Not the operator, not any single server, not the chain. Three layers each use the best privacy tool: **(1) money in/out** through Helius Solana Privacy Rings, so the trading account is not linked to the trader's public wallet; **(2) orders** are split in the browser into 3 random additive shares, one per node, and matched by a frequent batch auction that needs only addition; **(3) liquidation checks** run in Arcium MPC and return only yes/no. Hook: **"You can't hunt what you can't see."**

# 2. Non-negotiables

-   No single process ever holds a trader's plaintext order, position or PnL. Only the trader's browser reconstructs their own data.

-   The sequencer only ever handles ciphertext and public aggregates.

-   Every order carries BOTH a buy vector and a sell vector (one is all zeros), so side is hidden too.

-   Everything runs end-to-end on devnet with one command (docker compose up + the app).

-   Every shortcut is labelled in the UI or README as "hackathon simplification". Never claim something is private if it is not.

# 3. Tech stack

  -----------------------------------------------------------------------------------------------------------------------------------------------------------------
  **Part**             **Choice**
  -------------------- --------------------------------------------------------------------------------------------------------------------------------------------
  Chain                Solana devnet

  On-chain program     Anchor (Rust), program name ript_vault

  Off-chain services   TypeScript on Node 20; 3 node instances + 1 sequencer; docker-compose

  Shares library       TypeScript package with BigInt maths; tweetnacl for X25519 box encryption and ed25519 signatures

  Price                Pyth SOL/USD on devnet, plus a demo override to move price on command

  Collateral           A mock USDC SPL mint created by a script (6 decimals). Use a Rings-supported devnet asset for the Rings path if mock USDC is not supported

  Privacy deposits     Helius Privacy (Solana Rings) SDK

  MPC                  Arcium (Arcis circuit, arcium CLI) for the liquidation check

  TEE (optional)       Phala Cloud (Intel TDX, dstack Docker) for at least one node, with attestation shown in UI; otherwise local Docker

  Frontend             Next.js + Solana wallet adapter + Tailwind
  -----------------------------------------------------------------------------------------------------------------------------------------------------------------

# 4. Repo layout

ript/

programs/ript_vault/ Anchor program

packages/shares/ field maths, order encoding, encryption, tests

services/node/ one codebase, run 3x with NODE_ID=a\|b\|c

services/sequencer/ receipts, batch clock, clearing, on-chain commits

arcium/liquidation/ Arcis circuit + deploy scripts

app/ Next.js trading UI

scripts/ setup mint, fund wallets, demo bots, price mover

docker-compose.yml README.md STATUS.md DECISIONS.md

# 5. Core maths: the split-order batch auction

This is the heart of the project. Implement it first in packages/shares with full unit tests before any network code.

## 5.1 Field and sharing

-   Work in the prime field p = 2\^127 − 1 using BigInt (big enough that fixed-point products never wrap). Encode signed integers as x mod p; decode values above p/2 as negative.

-   Split x into 3 additive shares: s_a, s_b random in \[0, p); s_c = (x − s_a − s_b) mod p. Reconstruct by summing mod p.

-   Units: size in base lots (1 lot = 0.01 SOL). Prices in micro-USD integers. Fixed-point SCALE = 1,000,000 for pro-rata ratios. Never divide a share: division is only allowed after the browser reconstructs a value. Keep extra scale factors instead.

## 5.2 Price grid

-   At each batch open, take reference price P0 from Pyth (or the demo override). Build K = 41 ticks: tick_i = P0 × (1 + (i − 20) × 0.001), i = 0..40 (±2% in 0.1% steps). Clients fetch P0 and the batch id from the sequencer.

## 5.3 Order encoding (in the browser)

-   Buy, limit L, size q: D\[i\] = q if tick_i ≤ L else 0; S\[i\] = 0 for all i.

-   Sell, limit L, size q: S\[i\] = q if tick_i ≥ L else 0; D\[i\] = 0 for all i.

-   Market order: L = +∞ for buys, 0 for sells. Clamp leverage to max 10x in the client.

-   Split every entry of D and S into 3 shares. Node j gets (D_j, S_j), encrypted with tweetnacl box to node j's public X25519 key. Send the 3 ciphertexts + account id to the sequencer.

## 5.4 Batch clearing

1.  Each node decrypts only its own shares, sums D_j and S_j across all orders in the batch, and sends the summed vectors to the sequencer.

2.  Sequencer adds the 3 summed vectors → public totals D\[i\], S\[i\] (aggregate depth only, never individual orders).

3.  Clearing tick i\* = the tick that maximises V = min(D\[i\], S\[i\]); tie-break: closest to the middle tick. If V = 0, no trade this batch.

4.  Public ratios: rB = round(V × SCALE / D\[i\*\]), rS = round(V × SCALE / S\[i\*\]). Publish (batchId, i\*, price, V, rB, rS).

5.  Each node computes per-order fill shares locally: buyFill_j = D_j\[i\*\] × rB, sellFill_j = S_j\[i\*\] × rS (mod p). An order whose limit does not cross i\* has a 0 at i\*, so it fills 0 automatically. No comparisons needed.

6.  Rounding dust between the buy and sell totals goes to a protocol backstop account. Log it.

## 5.5 Position state (per account, per node, all shares)

-   pos_j += buyFill_j − sellFill_j (units: lots × SCALE).

-   cost_j += (buyFill_j − sellFill_j) × clearingPrice × 1,000,000 (cost carries an extra 10\^6 scale so funding can be added without division).

-   Funding every 10 batches: public rate f_ppm = clamp((avg clearing − oracle) / oracle, ±0.1%) in parts per million (integer). cost_j += pos_j × f_ppm × mark.

-   Unrealised PnL = pos × mark − cost. Each node can compute its share locally because mark is public. Collateral is a public number per pseudonymous account, added to node a's share only.

-   Never reconstruct any of these on a server. The browser fetches its 3 shares (signed request proving account ownership) and adds them.

# 6. Components

## 6.1 ript_vault (Anchor)

-   Accounts: Config (admin, mint, settlement authority, node pubkeys), Vault token account (PDA), TraderAccount (pseudonymous id, public collateral), BatchRecord (batch id, root hash of ciphertexts, clearing price, volume).

-   Instructions: initialize, deposit, withdraw, commit_batch, record_liquidation.

-   withdraw requires a settlement-authority signature over (account, amount, nonce). Hackathon simplification: the sequencer holds this key and signs only after collecting matching signed equity shares from all 3 nodes. Stretch: verify the 3 node ed25519 signatures on-chain via the instructions sysvar.

-   Commit a BatchRecord every 10 batches to save devnet fees; keep every batch in the sequencer log.

## 6.2 Sequencer

-   POST /order → returns a signed receipt {batchId, sha256(ciphertexts), seq}. Stores ciphertexts, forwards each to its node.

-   Batch clock: default 1s for the demo (configurable; Solana slots are 200ms). Pipeline: batch N+1 collects while N clears.

-   Runs steps 2--4 of section 5.4, broadcasts results over WebSocket, posts commit_batch.

-   GET /node-view/:node → raw recent share vectors for the "what a node sees" panel.

## 6.3 Node (x3)

-   Holds its X25519 secret key, decrypts only its shares, keeps position/cost shares per account in SQLite or memory + JSON snapshot.

-   Endpoints: receive order shares, return summed vectors for a batch, apply fills, return an account's shares to that account's signed request, sign equity shares for withdrawals, send its share to Arcium for liquidation checks.

## 6.4 Arcium liquidation check (timebox 6 hours)

-   Read the Arcium docs first. Write an Arcis circuit check_liquidation that takes the 3 encrypted shares of pos and cost, plus public mark, collateral and maintenance ratio (5%), reconstructs inside MPC, computes equity = collateral + pos × mark − cost, and returns only liquidate = equity \< 0.05 × \|pos\| × mark.

-   Run it every N batches for accounts with open positions. On true: sequencer submits a market order closing the position in the next batch, and record_liquidation stores only the account id and batch id.

-   Fallback if Arcium is not working by the timebox: run the same check inside node a, behind a feature flag, and label it in the UI as "fallback: single-node check, Arcium on roadmap".

## 6.5 Helius Rings deposit path (timebox 4 hours)

-   Read https://www.helius.dev/docs/privacy/llms.txt and the SDK page before writing code; names may have changed.

-   Flow: trader shields funds into a private balance, then transfers privately to the vault, so the deposit is not linked to their public trading wallet. Use a fresh pseudonymous trading key for the TraderAccount.

-   Fallback: normal public deposit, with the Rings button shown as "coming next" and the limitation written in the README.

## 6.6 App (Next.js)

-   Trade panel: long/short, size, leverage, market or limit. Shows the instant signed receipt.

-   My position: side, size, entry, PnL, liquidation distance --- reconstructed in the browser from 3 shares.

-   Batch feed: clearing price, volume, aggregate depth chart (D and S totals).

-   Node view panel: live raw shares from one node --- should look like random noise. This is the money shot of the demo.

-   Privacy badges: what is private vs public. Liquidations list (account id only).

-   Deposit (Rings / public) and withdraw.

# 7. Build order and timeboxes

  -------------------------------------------------------------------------------------------------------------------------------------------------------------
  **\#**   **Phase**                           **Done when**                                                                                          **Box**
  -------- ----------------------------------- ------------------------------------------------------------------------------------------------------ ---------
  1        packages/shares + tests             Tests pass: split/reconstruct, side hiding, clearing on a hand-made book, fills sum to V within dust   3h

  2        Anchor program + setup scripts      Deposit, withdraw, commit_batch work on devnet from a script                                           6h

  3        Sequencer + 3 nodes                 scripts/demo-bots.ts: 2 traders cross; positions are equal and opposite; node view is noise            7h

  4        App                                 Full trade loop in the browser with wallet                                                             6h

  5        Helius Rings deposit                Private deposit works, or fallback labelled                                                            4h

  6        Arcium liquidation                  Price move triggers yes/no liquidation, or fallback labelled                                           6h

  7        TEE (optional)                      Node a on Phala with attestation shown                                                                 2h

  8        README, demo video script, polish   Fresh clone runs with documented commands                                                              2h
  -------------------------------------------------------------------------------------------------------------------------------------------------------------

If time runs short, cut from the bottom: 7, then 6 (fallback), then 5 (fallback). Phases 1--4 are the product.

# 8. Demo script (≈3 minutes)

1.  Problem (20s): on public perps, big positions and liquidation levels are visible, so they get hunted.

2.  Deposit through Rings: the trading account has no link to the main wallet.

3.  Wallet A goes long, wallet B goes short. Show the instant receipt.

4.  Show the Node view panel: pure noise. Show the sequencer only sees ciphertext.

5.  Batch clears at one price. Each trader sees their own position; the public sees only price, volume and depth.

6.  Move the price with the demo override. Arcium returns "liquidate: yes". Nobody ever saw the liquidation price.

7.  Withdraw. Close with the hook: "You can't hunt what you can't see."

# 9. Known limitations (put in README)

-   Order vectors are not proven well-formed; a malicious client could send bad shares. Roadmap: ZK range proofs. Mitigation now: size capped by public collateral × max leverage, and over-leveraged accounts are liquidated next check.

-   Aggregate depth per tick is public after each batch. In thin batches one order can be guessed; enforce a minimum of 3 orders per batch before revealing depth (otherwise roll the batch over).

-   Withdrawal settlement key is held by the sequencer for the hackathon.

-   Collateral amount per pseudonymous account is visible to nodes.

-   Privacy holds only if at least one of the 3 nodes is honest; production runs them on different operators and TEE vendors.

# 10. README pitch block

**Ript --- private perps on Solana.** Every privacy perp hides one layer. Ript hides all three: Helius Rings unlinks your money, split-order nodes hide your trades from every server, and Arcium checks liquidations without ever seeing your position. Batch auctions every slot give one fair price and kill front-running. **You can't hunt what you can't see.**

# Reference links for the agent

-   Helius Privacy docs index: https://www.helius.dev/docs/privacy/llms.txt

-   Arcium docs: https://docs.arcium.com

-   Pyth on Solana: https://docs.pyth.network

-   Phala Cloud: https://docs.phala.network
