"use client";

import { useState } from "react";
import { useMarket } from "./MarketProvider";

/**
 * "Demo mode" as a frosted glass sign hanging from the top bar on two threads.
 * Shown only while the operator overrides the mark price (liquidation demos).
 */
export function DemoSign() {
  const { state } = useMarket();
  const [hidden, setHidden] = useState(false);
  if (!state?.oracle.override || hidden) return null;
  return (
    <div className="relative z-10 -mb-1 flex justify-center px-3">
      <div className="hang flex w-full max-w-[560px] flex-col items-center">
        <div className="flex w-[70%] justify-between">
          {[0, 1].map((k) => (
            <span key={k} className="flex flex-col items-center">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-text)]" />
              <span className="h-5 w-px bg-[var(--color-text)]/50" />
            </span>
          ))}
        </div>
        <div className="glass-sign flex w-full items-center gap-3 rounded-2xl px-4 py-3">
          <span className="text-xl leading-none" aria-hidden>
            👋
          </span>
          <div className="min-w-0 flex-1 text-left">
            <div className="display text-[15px] leading-tight font-semibold">Hello! You&apos;re watching a demo.</div>
            <div className="mt-0.5 text-[12px] leading-snug text-[var(--color-mute)]">
              The operator is moving the price by hand to show how a private liquidation works.
            </div>
          </div>
          <button
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-base text-[var(--color-dim)] hover:bg-black/5 hover:text-[var(--color-text)]"
            onClick={() => setHidden(true)}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
