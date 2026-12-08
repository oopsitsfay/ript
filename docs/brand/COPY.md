# Ript brand kit

## Files

| File | Use |
|---|---|
| `avatar-dark.png` (800×800) | X / Discord profile picture (default) |
| `avatar-light.png` | Profile picture, light version |
| `banner-x.png` (3000×1000) | X header. Live SOL-PERP chart from the devnet backend |
| `cover.png` (3200×1800, 16:9) | Submission cover, slides, link previews |
| `logo-dark.png`, `logo-light.png` | Mark + name on a dark / light background |
| `logo-transparent-white.png`, `logo-transparent-black.png` | Mark + name, transparent, for dark / light backgrounds |
| `mark-dark.png`, `mark-light.png` | Mark alone on a dark / light background |
| `mark-transparent-white.png`, `mark-transparent-black.png` | Mark alone, transparent |
| `mark-for-dark-bg.svg`, `mark-for-light-bg.svg` | Mark as vector |

`render.html` is the page these were rendered from (serve `app/out` and open `brand.html#banner-x` etc.).

## Bio (X, 160 characters max)

> Private perps on Solana. Money through Helius Rings, orders split across TEE nodes, margin checked in Arcium MPC. Live on devnet.

## Name line

> Ript · Private perps. Every layer.

## Main post (long, X Premium)

> Every trade on a public perp DEX is a signal someone else can trade against.
>
> Your position size is visible. Your entry is visible. Your liquidation price is visible. So anyone watching the chain knows exactly where your stop is and how much it takes to push price there. Large traders get hunted, copied and front-run, which is why most of them still trade on centralised exchanges.
>
> Private perps exist to fix this, but almost all of them protect one part of the trade and leave the rest public.
>
> Hide the deposits, and your orders and positions still sit in the open.
> Hide the order book, and the deposit still links the account to your wallet, while the risk engine sees every position to check margin.
> Hide the liquidation check, and the position it checks was public the moment you opened it.
>
> A position leaks through whichever layer is left open. So "private" only means something if every layer is covered.
>
> That's what Ript is: a perpetual futures exchange for SOL on Solana, private at every layer, with each layer handled by the tool built for it.
>
> 1. Money in and out: Helius Privacy Rings. You deposit into a ring and withdraw to a fresh trading key, so nobody can tie a wallet to an account.
>
> 2. Orders and positions: split-order nodes in TEEs. Your browser splits every order into three random shares and sends one to each node. A node only ever holds noise. Matching is a one-second batch auction that needs nothing but addition, so the nodes sum their shares and the batch clears at one price for everyone. No node ever sees an order, and nobody can jump the queue.
>
> 3. Margin and liquidations: Arcium MPC. The margin check runs over the same shares and returns one bit per account: liquidate or not. Your liquidation price is never revealed to anyone.
>
> What stays public is only what a market needs: the clearing price and total volume of each batch, committed to Solana. Your entry, PnL and liquidation price exist in one place: your browser.
>
> It's live on Solana devnet now. Connect a wallet, take test USDC, open a position, then open the privacy inspector and look at what a node actually holds: random numbers.
>
> ript-tan.vercel.app
>
> Built for the @solana Perps & Prediction Markets hackathon.

## Short post (280 characters)

> If your liquidation price is public, someone will trade against it.
>
> Ript is a perp DEX on Solana where it isn't. Deposits through Helius Rings, orders split across TEE nodes, liquidations checked in Arcium MPC.
>
> Nothing about your position is public.
>
> ript-tan.vercel.app

## Demo post (attach ript-demo.mp4)

> One trade on Ript, start to finish:
>
> Deposit 500 USDC. Open a 5x long on SOL. Filled at the batch price in one second.
>
> Then look at what the server holds: random numbers. Your position only exists in your browser.
>
> Private perps on Solana, live on devnet → ript-tan.vercel.app

## How it works (reply under the main post)

> How Ript matches orders nobody can read:
>
> Your browser turns an order into two vectors over a 41-tick price grid and splits every number into 3 random shares. Each node gets one share.
>
> Once a second, every node adds up its shares. Only the combined demand and supply come out, and the batch clears at one price.
>
> Addition works on shares, so no node ever needs to see an order.

## Post: the issue with private DEXs on Solana (long, X Premium)

> Most "private" DEXs on Solana aren't private. They just move who gets to see your trade.
>
> Here's what that usually looks like:
>
> The operator sees everything. Orders go to one server or one enclave that reads them in plain text to match them. You're no longer exposed to the chain, but you're fully exposed to whoever runs the box.
>
> Settlement gives it away. The order is hidden, but every fill lands on chain one trade at a time, with size and price. Watch the settlements and you rebuild the book.
>
> The deposit links you. You trade from a "private" account that was funded straight from your main wallet. Anyone can follow the money in.
>
> The risk engine sees every position. To check margin and liquidate, it needs your size, entry and collateral. So your liquidation price sits on a server, ready to be leaked or hunted.
>
> Each of these fixes one leak and leaves the others open. For a perp, one open layer is enough to expose the position.
>
> Ript is built so no single party ever holds your trade:
>
> → No one reads your order. Your browser splits it into three random shares across three nodes running in TEEs. Each node holds noise.
> → No per-trade settlement. Orders clear in one-second batch auctions at a single price. Only the batch total and clearing price go on chain.
> → No link from your wallet. Money goes in and out through Helius Privacy Rings.
> → No one sees your liquidation price. Margin is checked in Arcium MPC, which returns one bit: liquidate or not.
>
> Your entry, size, PnL and liquidation price exist only in your browser.
>
> Private perps on Solana. Every layer.
> Live on devnet → ript-tan.vercel.app
