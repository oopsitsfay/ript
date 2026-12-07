"use client";

import { useEffect, useRef } from "react";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { explorerTx } from "@/lib/chain";
import { ago, short, usd } from "@/lib/format";

/** Public liquidation feed: account id, batch, mark and on-chain record. Never size, entry or liquidation price. */
export function LiquidationsPanel() {
  const { liquidations, config, state } = useMarket();
  const t = useTrader();
  const cluster = config?.cluster ?? "devnet";
  const me = t.tradingKey?.publicKey.toBase58();
  const mine = me ? liquidations.find((l) => l.account === me) : undefined;
  const every = state?.engine.liquidations?.every;

  // Re-read my own position when I am liquidated.
  const seen = useRef<number | null>(null);
  const { refresh } = t;
  useEffect(() => {
    if (mine && seen.current !== mine.id) {
      seen.current = mine.id;
      void refresh();
    }
  }, [mine, refresh]);

  return (
    <section className="panel p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="label">Liquidations</div>
        <span className="rounded-full border border-[var(--color-warn)]/50 px-2 py-0.5 text-[10px] text-[var(--color-warn)]">
          fallback check: node a · Arcium on roadmap
        </span>
      </div>
      {mine && (
        <div className="mb-3 rounded border border-[var(--color-short)]/50 bg-[var(--color-short)]/10 p-2 text-xs text-[var(--color-short)]">
          Your account was liquidated after batch {mine.batchId} at mark {usd(BigInt(mine.mark))}. The position moved to the insurance account at that
          mark; your remaining collateral stays withdrawable.
        </div>
      )}
      {liquidations.length === 0 ? (
        <p className="text-xs text-[var(--color-mute)]">None yet. Every account is checked{every ? ` every ${every} batches` : ""}.</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {liquidations.slice(0, 8).map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2">
              <span className={`num ${l.account === me ? "text-[var(--color-short)]" : ""}`}>{short(l.account, 5)}</span>
              <span className="text-[var(--color-mute)]">batch {l.batchId}</span>
              <span className="text-[var(--color-mute)]">{ago(l.at)}</span>
              {l.signature ? (
                <a className="underline" href={explorerTx(l.signature, cluster)} target="_blank" rel="noreferrer">
                  on chain
                </a>
              ) : (
                <span className="text-[var(--color-mute)]">recording…</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] leading-snug text-[var(--color-mute)]">
        Public: which trading key, which batch. Never its size, entry or liquidation price. Hackathon fallback: node a rebuilds positions to answer
        yes/no; nodes b and c seal their shares to it, so the sequencer relays but cannot read them. Arcium MPC replaces this so no single party sees
        a position.
      </p>
    </section>
  );
}
