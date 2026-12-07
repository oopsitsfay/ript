"use client";

import { describePosition } from "@ript/shares";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { ago, signed, usd } from "@/lib/format";

function Cell({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className="min-w-0">
      <div className="label text-[9.5px]">{label}</div>
      <div className={`num mt-1 truncate text-[15px] ${className}`}>{children}</div>
    </div>
  );
}

export function PositionPanel({ bare = false }: { bare?: boolean }) {
  const { mark, config } = useMarket();
  const t = useTrader();
  const dec = config?.mintDecimals ?? 6;
  const p = t.position;
  const collateralMicro = t.collateral !== null ? (t.collateral * 1_000_000n) / 10n ** BigInt(dec) : 0n;
  const v = p && mark ? describePosition(p.pos, p.cost, mark, collateralMicro) : null;
  const markUsd = mark ? Number(mark) / 1e6 : 0;
  const dist = v?.liquidationUsd && markUsd ? ((v.liquidationUsd - markUsd) / markUsd) * 100 : null;
  const sideColor = v?.side === "long" ? "text-[var(--color-long)]" : v?.side === "short" ? "text-[var(--color-short)]" : "text-[var(--color-mute)]";
  const notional = v ? Math.abs(v.sizeSol) * markUsd : 0;
  const lev = v && v.equityUsd > 0 ? notional / v.equityUsd : null;
  // how close to liquidation: 0 (safe) … 1 (at the line), shown as a bar
  const danger = v && v.side !== "flat" && v.equityUsd > 0 ? Math.min(1, (0.05 * notional) / v.equityUsd) : 0;

  return (
    <section className={bare ? "p-4" : "panel p-4"}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="label">My position</div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--color-dim)]">
          <span className="chip border-[var(--color-long)]/30 text-[var(--color-long)]">
            <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden>
              <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            rebuilt in this tab from 3 shares
          </span>
          {p && (
            <span>
              batch {p.lastBatch} · {ago(p.readAt)}
            </span>
          )}
        </div>
      </div>

      {!t.tradingKey ? (
        <div className="rounded-lg border border-dashed border-[var(--color-line-2)] p-6 text-center text-sm text-[var(--color-mute)]">
          Connect a wallet and create a trading key to see your position.
        </div>
      ) : !v ? (
        <div className="p-6 text-center text-sm text-[var(--color-mute)]">Reading shares from the 3 nodes…</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-x-4 gap-y-4 sm:grid-cols-4 xl:grid-cols-7">
            <Cell label="Side" className={`font-semibold capitalize ${sideColor}`}>
              {v.side}
            </Cell>
            <Cell label="Size">{Math.abs(v.sizeSol).toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL</Cell>
            <Cell label="Entry">{v.entryUsd !== null ? usd(v.entryUsd, 3) : "—"}</Cell>
            <Cell label="Mark">{usd(markUsd, 3)}</Cell>
            <Cell label="Unrealised PnL" className={v.pnlUsd >= 0 ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}>
              {signed(v.pnlUsd)}
            </Cell>
            <Cell label="Equity">
              {usd(v.equityUsd)}
              {lev !== null && v.side !== "flat" && <span className="ml-1 text-[11px] text-[var(--color-dim)]">{lev.toFixed(1)}x</span>}
            </Cell>
            <Cell label="Liquidation" className="text-[var(--color-warn)]">
              {v.liquidationUsd !== null ? usd(v.liquidationUsd) : "—"}
              {dist !== null && (
                <span className="ml-1 text-[11px] text-[var(--color-dim)]">
                  {dist >= 0 ? "+" : ""}
                  {dist.toFixed(1)}%
                </span>
              )}
            </Cell>
          </div>
          {v.side !== "flat" && (
            <div className="mt-4">
              <div className="mb-1 flex justify-between text-[10.5px] text-[var(--color-dim)]">
                <span>margin health</span>
                <span>{danger < 0.5 ? "healthy" : danger < 0.8 ? "watch" : "near liquidation"}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-line-2)]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(4, danger * 100)}%`,
                    background: danger < 0.5 ? "var(--color-long)" : danger < 0.8 ? "var(--color-warn)" : "var(--color-short)",
                  }}
                />
              </div>
            </div>
          )}
        </>
      )}
      <p className="mt-4 text-[11px] leading-snug text-[var(--color-dim)]">
        Each node returns its share encrypted to a one-time key in this tab, and only this tab adds them up. Temporary fallbacks that do see it: the withdrawal
        check (sequencer, at withdrawal time) and the liquidation check (node a). Arcium MPC replaces both. Entry includes funding.
      </p>
    </section>
  );
}
