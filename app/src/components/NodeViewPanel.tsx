"use client";

import { useEffect, useState } from "react";
import { api, type NodeView } from "@/lib/api";
import { useMarket } from "./MarketProvider";

/** The money shot: everything one node holds is uniformly random 127-bit numbers. */
export function NodeViewPanel({ bare = false }: { bare?: boolean }) {
  const { config } = useMarket();
  const [node, setNode] = useState<"a" | "b" | "c">("a");
  const [view, setView] = useState<NodeView | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!config) return;
    let stop = false;
    const load = () =>
      api
        .nodeView(node)
        .then((v) => !stop && (setView(v), setErr(null)))
        .catch((e) => !stop && setErr((e as Error).message));
    void load();
    const t = setInterval(load, 1500);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [config, node]);

  return (
    <section className={bare ? "p-4" : "panel p-4"}>
      <div className="mb-2 flex items-center justify-between">
        <div className="label">What a node sees</div>
        <div className="flex gap-1">
          {(["a", "b", "c"] as const).map((n) => (
            <button
              key={n}
              className={`num h-7 w-7 rounded text-xs ${node === n ? "bg-[var(--color-accent)] text-white" : "border border-[var(--color-line)] text-[var(--color-mute)]"}`}
              onClick={() => setNode(n)}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-3 text-[11px] text-[var(--color-mute)]">
        Live from node {node}: its share of recent orders (depth around mid) and of account positions. Random numbers mod 2¹²⁷−1, no side, no size, no
        price.
      </p>
      {err && <div className="text-xs text-[var(--color-short)]">{err}</div>}
      {view && (
        <div className="num space-y-3 text-[10px] leading-tight">
          <div>
            <div className="label mb-1">orders (D / S shares)</div>
            {view.recentOrders.slice(0, 5).map((o, i) => (
              <div key={`${o.batchId}-${i}-${o.D[0]}`} className="flash mb-1 rounded bg-[var(--color-ink-2)] p-1.5">
                <div className="text-[var(--color-mute)]">
                  batch {o.batchId} · acct {o.account}
                </div>
                <div className="break-all text-[var(--color-long)]/80">{o.D.slice(0, 2).join(" ")}</div>
                <div className="break-all text-[var(--color-short)]/80">{o.S.slice(0, 2).join(" ")}</div>
              </div>
            ))}
            {view.recentOrders.length === 0 && <div className="text-[var(--color-mute)]">no orders yet</div>}
          </div>
          <div>
            <div className="label mb-1">positions (pos / cost shares) · {view.accounts} accounts</div>
            {view.positions.slice(0, 5).map((p) => (
              <div key={p.account} className="mb-1 rounded bg-[var(--color-ink-2)] p-1.5">
                <span className="text-[var(--color-mute)]">{p.account}</span> <span className="break-all">{p.pos}</span>
                <div className="break-all text-[var(--color-mute)]">{p.cost}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
