"use client";

import { describePosition } from "@ript/shares";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { ago, signed, usd } from "@/lib/format";

function Stat({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className={`num text-lg ${className}`}>{children}</div>
    </div>
  );
}

export function PositionPanel() {
  const { mark, config } = useMarket();
  const t = useTrader();
  const dec = config?.mintDecimals ?? 6;
  const p = t.position;
  const collateralMicro = t.collateral !== null ? (t.collateral * 1_000_000n) / 10n ** BigInt(dec) : 0n;
  const v = p && mark ? describePosition(p.pos, p.cost, mark, collateralMicro) : null;
  const markUsd = mark ? Number(mark) / 1e6 : 0;
  const dist = v?.liquidationUsd && markUsd ? ((v.liquidationUsd - markUsd) / markUsd) * 100 : null;
  const sideColor = v?.side === "long" ? "text-[var(--color-long)]" : v?.side === "short" ? "text-[var(--color-short)]" : "";

  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="label">My position</div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--color-mute)]">
          <span className="rounded-full border border-[var(--color-long)]/40 px-2 py-0.5 text-[var(--color-long)]">rebuilt in your browser from 3 shares</span>
          {p && <span>as of batch {p.lastBatch} · {ago(p.readAt)}</span>}
        </div>
      </div>
      {!t.tradingKey ? (
        <p className="text-sm text-[var(--color-mute)]">Connect a wallet and create a trading key to see your position.</p>
      ) : !v ? (
        <p className="text-sm text-[var(--color-mute)]">Reading shares from the 3 nodes…</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
          <Stat label="Side" className={`${sideColor} font-semibold capitalize`}>
            {v.side}
          </Stat>
          <Stat label="Size">{Math.abs(v.sizeSol).toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL</Stat>
          <Stat label="Entry">{v.entryUsd !== null ? usd(v.entryUsd, 4) : "—"}</Stat>
          <Stat label="PnL" className={v.pnlUsd >= 0 ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}>
            {signed(v.pnlUsd)}
          </Stat>
          <Stat label="Equity">{usd(v.equityUsd)}</Stat>
          <Stat label="Liquidation">
            {v.liquidationUsd !== null ? usd(v.liquidationUsd) : "—"}
            {dist !== null && <span className="ml-1 text-xs text-[var(--color-mute)]">({dist >= 0 ? "+" : ""}{dist.toFixed(1)}%)</span>}
          </Stat>
        </div>
      )}
      <p className="mt-3 text-[11px] text-[var(--color-mute)]">
        Each node returns its share encrypted to a one-time key in this tab, and only this tab adds them up. Hackathon fallbacks that do see it:
        the withdrawal check (sequencer, at withdrawal time) and the liquidation check (node a); Arcium MPC replaces both. Entry includes funding paid or received.
      </p>
    </section>
  );
}
