/** One trade, five moments: what everyone can see next to what only the trader sees. */

function Redacted({ w = "4.5rem" }: { w?: string }) {
  return <span className="redact" style={{ width: w }} aria-label="hidden" />;
}

function Noise({ n = 22 }: { n?: number }) {
  return <span className="break-all text-[var(--color-dim)]">{"7f3a91c0e4b25d8816fa0c2be97d4413a6c5f08e21b9".slice(0, n)}…</span>;
}

const ROWS: { k: string; tool: string; pub: React.ReactNode; you: React.ReactNode }[] = [
  {
    k: "Deposit",
    tool: "Helius Privacy Rings",
    pub: (
      <>
        <div>ring.deposit · from 7xKp…9fQa</div>
        <div>
          to Privacy Ring · amount <Redacted w="3.5rem" />
        </div>
        <div className="text-[var(--color-dim)]">No trading account named</div>
      </>
    ),
    you: (
      <>
        <div className="text-[var(--color-long)]">+500.00 USDC</div>
        <div>into trading key F1Pi…FW6z</div>
      </>
    ),
  },
  {
    k: "Order",
    tool: "Split-order nodes in TEEs",
    pub: (
      <>
        <div>
          batch #46211 · side <Redacted w="2.5rem" /> size <Redacted w="3rem" />
        </div>
        <div>
          node a holds <Noise />
        </div>
        <div>
          node b holds <Noise n={18} />
        </div>
      </>
    ),
    you: (
      <>
        <div className="text-[var(--color-long)]">Long 8.42 SOL</div>
        <div>market · 5x · $100 margin</div>
      </>
    ),
  },
  {
    k: "Order book",
    tool: "1 s batch auction",
    pub: (
      <>
        <div>batch #46211 · 3 orders</div>
        <div>clears at $59.5340 · volume 8.42 SOL</div>
        <div className="text-[var(--color-dim)]">No book of single orders exists</div>
      </>
    ),
    you: (
      <>
        <div>Filled 8.42 SOL at $59.5340</div>
        <div>same price as everyone in the batch</div>
      </>
    ),
  },
  {
    k: "Position and liquidation",
    tool: "Arcium MPC",
    pub: (
      <>
        <div>
          account F1Pi…FW6z · entry <Redacted w="3.5rem" />
        </div>
        <div>
          liq. price <Redacted w="3.5rem" /> · check → <b className="text-[var(--color-text)]">0</b>
        </div>
        <div className="text-[var(--color-dim)]">One bit per account: liquidate or not</div>
      </>
    ),
    you: (
      <>
        <div>Entry $59.593 · PnL −$2.00</div>
        <div>Liquidation at $31.36</div>
      </>
    ),
  },
  {
    k: "Withdrawal",
    tool: "Helius Privacy Rings",
    pub: (
      <>
        <div>ring.withdraw · to 9Yeg…xxzM</div>
        <div>
          amount <Redacted w="3.5rem" /> · from <Redacted w="4rem" />
        </div>
        <div className="text-[var(--color-dim)]">Not linked to any trading account</div>
      </>
    ),
    you: (
      <>
        <div className="text-[var(--color-long)]">−200.00 USDC</div>
        <div>back to your wallet, margin-checked</div>
      </>
    ),
  },
  {
    k: "On Solana",
    tool: "ript_vault program",
    pub: (
      <>
        <div>commit_batch #46200–46319</div>
        <div>root 3f9a…c21e · clearing prices · volumes</div>
        <div className="text-[var(--color-dim)]">Proof the batches ran, nothing per trader</div>
      </>
    ),
    you: (
      <>
        <div>Receipt #91345 · signature verified</div>
        <div>your order is in batch 46211</div>
      </>
    ),
  },
];

export function PrivacyPreview() {
  return (
    <div className="panel overflow-hidden">
      <div className="hidden grid-cols-[11rem_1fr_1fr] gap-6 border-b border-[var(--color-line)] px-6 py-3 md:grid">
        <div className="label">Step</div>
        <div className="label">What everyone sees</div>
        <div className="label">What you see</div>
      </div>
      {ROWS.map((r) => (
        <div key={r.k} className="grid gap-3 border-b border-[var(--color-line)] px-5 py-5 last:border-b-0 md:grid-cols-[11rem_1fr_1fr] md:gap-6 md:px-6">
          <div>
            <div className="font-semibold">{r.k}</div>
            <div className="mt-0.5 text-xs text-[var(--color-dim)]">{r.tool}</div>
          </div>
          <div className="rounded-lg bg-[var(--color-panel-2)] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[var(--color-mute)]">
            <div className="label mb-1.5 md:hidden">Everyone sees</div>
            {r.pub}
          </div>
          <div className="rounded-lg border border-[var(--color-line-2)] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[var(--color-text)]">
            <div className="label mb-1.5 md:hidden">You see</div>
            {r.you}
          </div>
        </div>
      ))}
    </div>
  );
}
