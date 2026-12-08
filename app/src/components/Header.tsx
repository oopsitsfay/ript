"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useMarket } from "./MarketProvider";
import { Logo } from "./Logo";
import { SiteMenu } from "./SiteMenu";
import { usd } from "@/lib/format";

function Countdown({ closesAt, batchMs }: { closesAt: number; batchMs: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, closesAt - now);
  const pct = Math.min(100, (left / Math.max(batchMs, 1)) * 100);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="num w-9 text-right">{(left / 1000).toFixed(1)}s</span>
      <span className="h-1 w-12 overflow-hidden rounded-full bg-[var(--color-line-2)]">
        <span className="block h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-100" style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

function Stat({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`shrink-0 ${className}`}>
      <div className="label text-[9px] leading-tight">{label}</div>
      <div className="text-[12.5px] leading-tight">{children}</div>
    </div>
  );
}

export function Header() {
  const { config, batch, mark, marks, state, wsConnected, funding } = useMarket();
  const override = state?.oracle.override;

  // change over the loaded history (up to 2 h)
  const change = useMemo(() => {
    if (marks.length < 2 || !mark) return null;
    const first = Number(marks[0]![1]);
    return ((Number(mark) - first) / first) * 100;
  }, [marks, mark]);
  const span = marks.length > 1 ? Math.round((marks[marks.length - 1]![0] - marks[0]![0]) / 60_000) : 0;
  const nodesUp = state?.nodes.filter((n) => n.ok).length ?? 0;
  const lastFunding = funding[0];

  return (
    <header className="pointer-events-none relative top-0 z-20 sm:sticky pt-[max(10px,env(safe-area-inset-top))] pb-1">
      <div className="mx-auto flex max-w-[1600px] items-center gap-2 px-3 md:gap-3">
        <div className="glass-pill solid pointer-events-auto flex h-12 shrink-0 items-center gap-3 px-3.5 sm:px-4">
          <Link href="/" aria-label="Ript home" className="shrink-0">
            <span className="sm:hidden">
              <Logo size={20} withText={false} />
            </span>
            <span className="hidden sm:inline">
              <Logo size={20} />
            </span>
          </Link>
          <div className="hidden shrink-0 items-center gap-2 border-l border-[var(--color-line-2)] pl-3 md:flex">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-gradient-to-br from-[#9945ff] to-[#14f195] text-[10px] font-black text-black">S</span>
            <span className="font-semibold">SOL-PERP</span>
            {config && <span className="chip">{config.cluster}</span>}
          </div>
        </div>

        <div className="glass-pill solid c pointer-events-auto flex h-12 min-w-0 flex-1 items-center">
          <div className="flex min-w-0 flex-1 items-center gap-6 overflow-x-auto px-4 [&::-webkit-scrollbar]:hidden">
            <div className="shrink-0">
              <div className="num text-[15px] leading-tight font-semibold">{usd(mark, 3)}</div>
              {change !== null && (
                <div className={`num text-[10.5px] leading-tight ${change >= 0 ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}`}>
                  {change >= 0 ? "+" : ""}
                  {change.toFixed(2)}% <span className="text-[var(--color-dim)]">{span >= 1 ? `${span}m` : ""}</span>
                </div>
              )}
            </div>
            <span className="hidden font-semibold whitespace-nowrap sm:inline md:hidden">SOL-PERP</span>
            <Stat label="Oracle" className="hidden md:block">
              <span className="num text-[var(--color-mute)]">
                {state?.oracle.source === "pyth" ? "Pyth " : ""}
                {usd(state?.oracle.oracle ? BigInt(state.oracle.oracle) : null, 3)}
              </span>
              {override && <span className="ml-1 text-[var(--color-warn)]">override</span>}
            </Stat>
            <Stat label={`Batch #${batch?.batchId ?? "—"}`} className="hidden sm:block">
              {batch ? <Countdown closesAt={batch.closesAt} batchMs={config?.batchMs ?? 1000} /> : "—"}
            </Stat>
            <Stat label="Orders in batch" className="hidden md:block">
              <span className="num">
                {batch?.orderCount ?? 0}
                <span className="text-[var(--color-dim)]"> / min {batch?.minOrders ?? config?.minOrders ?? 3}</span>
              </span>
            </Stat>
            <Stat label="Funding" className="hidden lg:block">
              <span className="num text-[var(--color-mute)]">{lastFunding ? `${(Number(lastFunding.fundingPpm) / 1e4).toFixed(3)}%` : "0.000%"}</span>
              <span className="text-[var(--color-dim)]"> / 10 batches</span>
            </Stat>
            <Stat label="Network" className="hidden md:block">
              <span className="flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${wsConnected ? "pulse bg-[var(--color-long)]" : "bg-[var(--color-short)]"}`} />
                <span className="text-[var(--color-mute)]">{wsConnected ? "live" : "offline"}</span>
                <span className="num ml-1 text-[var(--color-mute)]">
                  nodes{" "}
                  {(state?.nodes ?? []).map((n) => (
                    <span key={n.node} className={n.ok ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}>
                      {n.node}
                    </span>
                  ))}
                  {state && nodesUp < 3 && <span className="text-[var(--color-short)]"> degraded</span>}
                </span>
              </span>
            </Stat>
          </div>
        </div>

        <div className="glass-pill solid r pointer-events-auto flex h-12 shrink-0 items-center p-1.5">
          <WalletMultiButton />
        </div>
        <SiteMenu
          links={[
            { href: "/", label: "Home" },
            { href: "/#design", label: "Design" },
            { href: "/#flow", label: "How a trade works" },
            { href: "/#stack", label: "Stack" },
          ]}
        />
      </div>
      {state?.engine.halted && (
        <div className="pointer-events-auto mx-auto mt-2 w-fit rounded-full border border-[var(--color-short)]/30 bg-white/80 px-4 py-1 text-center text-xs text-[var(--color-short)] backdrop-blur">
          sequencer halted: {state.engine.halted}
        </div>
      )}
    </header>
  );
}
