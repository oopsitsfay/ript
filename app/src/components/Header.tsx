"use client";

import { useEffect, useState } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useMarket } from "./MarketProvider";
import { usd } from "@/lib/format";

function Countdown({ closesAt }: { closesAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, closesAt - now);
  return <span className="num">{(left / 1000).toFixed(1)}s</span>;
}

export function Header() {
  const { config, batch, mark, state, wsConnected } = useMarket();
  const override = state?.oracle.override;
  return (
    <header className="sticky top-0 z-10 border-b border-[var(--color-line)] bg-[var(--color-ink)]/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-xl font-black tracking-tight">ript</span>
          <span className="text-xs text-[var(--color-mute)]">private perps</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-[var(--color-line)] px-2 py-0.5 text-xs font-semibold">SOL-PERP</span>
          {config && <span className="rounded border border-[var(--color-line)] px-2 py-0.5 text-xs text-[var(--color-mute)]">{config.cluster}</span>}
        </div>
        <div>
          <div className="label">Mark</div>
          <div className="num text-lg font-semibold">{usd(mark, 4)}</div>
        </div>
        <div>
          <div className="label">Oracle</div>
          <div className="num text-sm text-[var(--color-mute)]">
            {state?.oracle.source === "pyth" ? "Pyth" : "fixed"} {usd(state?.oracle.oracle ? BigInt(state.oracle.oracle) : null, 4)}
            {override && <span className="ml-1 text-[var(--color-warn)]">(demo override)</span>}
          </div>
        </div>
        <div>
          <div className="label">Batch</div>
          <div className="num text-sm">
            #{batch?.batchId ?? "—"} · {batch ? <Countdown closesAt={batch.closesAt} /> : "—"} · {batch?.orderCount ?? 0} orders
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[var(--color-mute)]">
          <span className={`inline-block h-2 w-2 rounded-full ${wsConnected ? "bg-[var(--color-long)]" : "bg-[var(--color-short)]"}`} />
          {wsConnected ? "live" : "offline"}
          {state?.nodes && (
            <span className="ml-2">
              nodes{" "}
              {state.nodes.map((n) => (
                <span key={n.node} className={n.ok ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}>
                  {n.node}
                </span>
              ))}
            </span>
          )}
        </div>
        <div className="ml-auto">
          <WalletMultiButton />
        </div>
      </div>
      {state?.engine.halted && (
        <div className="bg-[var(--color-short)]/20 px-4 py-1 text-center text-xs text-[var(--color-short)]">sequencer halted: {state.engine.halted}</div>
      )}
    </header>
  );
}
