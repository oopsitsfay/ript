"use client";

import { Providers } from "./Providers";
import { Header } from "./Header";
import { AccountPanel } from "./AccountPanel";
import { TradePanel } from "./TradePanel";
import { PositionPanel } from "./PositionPanel";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { BatchFeed } from "./BatchFeed";
import { NodeViewPanel } from "./NodeViewPanel";
import { PrivacyPanel } from "./PrivacyPanel";
import { LiquidationsPanel } from "./LiquidationsPanel";
import { useMarket } from "./MarketProvider";

function Body() {
  const { error, config } = useMarket();
  return (
    <div className="min-h-screen">
      <Header />
      {error && !config && (
        <div className="mx-auto max-w-3xl p-6">
          <div className="panel p-4 text-sm text-[var(--color-warn)]">{error}. Start the services (see README), then this page connects by itself.</div>
        </div>
      )}
      <main className="mx-auto grid max-w-[1500px] grid-cols-1 gap-4 p-4 lg:grid-cols-[340px_minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-4">
          <AccountPanel />
          <TradePanel />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <PositionPanel />
          <BatchFeed />
          <ReceiptsPanel />
        </div>
        <div className="flex flex-col gap-4">
          <NodeViewPanel />
          <LiquidationsPanel />
          <PrivacyPanel />
        </div>
      </main>
      <footer className="pb-8 text-center text-xs text-[var(--color-mute)]">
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
