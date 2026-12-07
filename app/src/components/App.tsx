"use client";

import { useEffect, useRef, useState } from "react";
import { Providers } from "./Providers";
import { Header } from "./Header";
import { DemoSign } from "./DemoSign";
import { Ambient } from "./Ambient";
import { AccountPanel } from "./AccountPanel";
import { TradePanel } from "./TradePanel";
import { PositionPanel } from "./PositionPanel";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { BatchFeed } from "./BatchFeed";
import { NodeViewPanel } from "./NodeViewPanel";
import { PrivacyPanel } from "./PrivacyPanel";
import { LiquidationsPanel } from "./LiquidationsPanel";
import { PriceChart } from "./terminal/PriceChart";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { usd } from "@/lib/format";

type Tab = "position" | "orders" | "batches" | "liquidations" | "inspector";

function Tabs() {
  const [tab, setTab] = useState<Tab>("position");
  const { orders } = useTrader();
  const { liquidations } = useMarket();
  const tabs: { k: Tab; label: string; count?: number; accent?: boolean }[] = [
    { k: "position", label: "Position" },
    { k: "orders", label: "Orders", count: orders.length || undefined },
    { k: "batches", label: "Batches" },
    { k: "liquidations", label: "Liquidations", count: liquidations.length || undefined },
    { k: "inspector", label: "Privacy inspector", accent: true },
  ];
  return (
    <div className="panel overflow-hidden">
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--color-line)] px-2 [&::-webkit-scrollbar]:hidden" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.k}
            role="tab"
            aria-selected={tab === t.k}
            onClick={() => setTab(t.k)}
            className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-[13px] font-medium transition ${
              tab === t.k ? "border-[var(--color-accent)] text-[var(--color-text)]" : "border-transparent text-[var(--color-mute)] hover:text-[var(--color-text)]"
            }`}
          >
            {t.accent && <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]" />}
            {t.label}
            {t.count !== undefined && <span className="num rounded bg-[var(--color-panel-2)] px-1.5 text-[10.5px] text-[var(--color-mute)]">{t.count}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-[280px]">
        {tab === "position" && <PositionPanel bare />}
        {tab === "orders" && <ReceiptsPanel bare />}
        {tab === "batches" && <BatchFeed bare />}
        {tab === "liquidations" && <LiquidationsPanel bare />}
        {tab === "inspector" && (
          <div className="grid gap-0 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:divide-x lg:divide-[var(--color-line)]">
            <NodeViewPanel bare />
            <PrivacyPanel bare />
          </div>
        )}
      </div>
    </div>
  );
}

/** Shown wherever you are in the app when your own account is liquidated. */
function LiquidationAlert() {
  const { liquidations } = useMarket();
  const t = useTrader();
  const me = t.tradingKey?.publicKey.toBase58();
  const mine = me ? liquidations.find((l) => l.account === me) : undefined;
  const [dismissed, setDismissed] = useState<number | null>(null);
  const seen = useRef<number | null>(null);
  const { refresh } = t;
  useEffect(() => {
    if (mine && seen.current !== mine.id) {
      seen.current = mine.id;
      void refresh();
    }
  }, [mine, refresh]);
  if (!mine || dismissed === mine.id) return null;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[var(--color-short)]/40 bg-[var(--color-short)]/10 px-4 py-2.5 text-sm text-[var(--color-short)]">
      <span className="font-semibold">Liquidated</span>
      <span className="text-[var(--color-text)]/80">
        after batch {mine.batchId} at mark {usd(BigInt(mine.mark))}. Your position moved to the insurance account; remaining collateral stays withdrawable.
      </span>
      <button className="ml-auto text-xs text-[var(--color-mute)] hover:text-[var(--color-text)]" onClick={() => setDismissed(mine.id)}>
        dismiss
      </button>
    </div>
  );
}

/** Order entry and account. Until the account is funded, the onboarding steps come first. */
function Sidebar() {
  const t = useTrader();
  const funded = !!t.tradingKey && !!t.collateral && t.collateral > 0n;
  return (
    <aside className="flex flex-col gap-3 lg:sticky lg:top-[68px] lg:col-start-2 lg:row-span-2 lg:row-start-1">
      {/* CSS order, not JSX order: the panels keep their state when the order flips */}
      <div className={funded ? "order-1" : "order-2"}>
        <TradePanel />
      </div>
      <div className={funded ? "order-2" : "order-1"}>
        <AccountPanel />
      </div>
    </aside>
  );
}

function Body() {
  const { error, config } = useMarket();
  return (
    <div className="min-h-screen">
      <Ambient quiet />
      <Header />
      <DemoSign />
      {error && !config && (
        <div className="mx-auto max-w-3xl p-6">
          <div className="panel p-4 text-sm text-[var(--color-warn)]">{error}. Start the services (see README), then this page connects by itself.</div>
        </div>
      )}
      <main className="mx-auto grid max-w-[1600px] grid-cols-1 items-start gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-1">
          <LiquidationAlert />
          <PriceChart />
        </div>
        <Sidebar />
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Tabs />
        </div>
      </main>
      <footer className="px-4 pt-2 pb-6 text-center text-[11px] text-[var(--color-dim)]">
        Ript · hackathon build on {config?.cluster ?? "…"} · mock USDC · <span className="italic">You can&apos;t hunt what you can&apos;t see.</span>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <Providers>
      <Body />
    </Providers>
  );
}
