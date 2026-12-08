# Ript demo (2 min 30 s)

Video: [ript-demo.mp4](ript-demo.mp4). Recorded on the live devnet deployment: a fresh wallet creates a trading key, gets test USDC, deposits, opens a 5x long, and the fill, position and node views are all real.

Narration to read over it, one block per caption.

**0:00 · Landing.** Ript is a perpetual futures exchange for SOL on Solana, private at every layer. Money in and out, orders and positions, and liquidations are each covered by the tool built for that job: Helius Privacy Rings, split-order nodes in TEEs, and Arcium MPC.

**0:12 · The market.** This is live on devnet. The mark comes from Pyth, a new batch auction opens every second, and three share nodes hold the order flow.

**0:20 · The gap.** Other private perps hide one part of a trade. But a position leaks through whatever is left public: the deposit that funded it, the orders that built it, or the margin check that watches it.

**0:33 · The design.** Ript closes all three. Deposits go through Rings, orders are split across nodes running in TEEs, and margin is checked in MPC, which answers only yes or no.

**0:45 · How a trade works.** Your browser splits each order into three random shares, one per node. Matching is a batch auction that only needs addition, so nodes sum their shares without ever seeing an order.

**1:00 · Terminal.** Connect a wallet. It signs one message, which derives a separate trading key. That key signs every order, so there are no wallet pop-ups while you trade.

**1:15 · Fund.** Take test USDC and deposit 500 into the vault on Solana.

**1:30 · Trade.** Open a 5x long. The order is encrypted to the three nodes in the browser, and a signed receipt comes back at once.

**1:40 · Fill.** It fills in the next batch at the single clearing price. Everyone in the batch gets the same price, so there is no queue to jump and nothing to front-run.

**1:50 · Position.** Entry, PnL and liquidation price are rebuilt only in this tab, from three encrypted answers. No server ever holds them.

**2:00 · Privacy inspector.** This is what a node actually holds: random numbers. Any one node, or the sequencer, learns nothing about your side or size.

**2:15 · Close.** Ript. Private perps, every layer. Live on Solana devnet at ript-tan.vercel.app.
