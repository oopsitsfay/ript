"use client";

/** Live pieces of the landing page: network stats and a real node's view. Fail quietly if the backend is down. */

import { useEffect, useState } from "react";
import { api, type BatchResult, type NodeView, type SeqState } from "@/lib/api";
import { usd } from "@/lib/format";

function usePoll<T>(fn: () => Promise<T>, ms: number): T | null {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () => fn().then((x) => !stop && setV(x)).catch(() => undefined);
    void load();
    const t = setInterval(load, ms);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms]);
  return v;
}

export function LiveStats() {
  const state = usePoll<SeqState>(api.state, 3000);
  const batches = usePoll<BatchResult[]>(() => api.batches(60), 5000);
  const cleared = batches?.filter((b) => b.status === "cleared" && BigInt(b.V) > 0n) ?? [];
  const last = cleared[0];
  const nodesUp = state?.nodes.filter((n) => n.ok).length ?? 0;
  const items = [
    { k: "SOL mark", v: state?.mark ? usd(BigInt(state.mark), 2) : "—", sub: state?.oracle.source === "pyth" ? "Pyth oracle" : "oracle" },
    { k: "Batch", v: state ? `#${state.engine.openBatch.toLocaleString("en-US")}` : "—", sub: "one auction per second" },
    { k: "Last clearing price", v: last ? usd(BigInt(last.price), 2) : "—", sub: last ? `batch #${last.batchId}` : "waiting for a cross" },
    { k: "Share nodes", v: state ? `${nodesUp} / 3` : "—", sub: state ? (nodesUp === 3 ? "all online" : "degraded") : "connecting…" },
  ];
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)]/70 backdrop-blur md:grid-cols-4">
      {items.map((i, n) => (
        <div key={i.k} className={`p-5 ${n ? "border-l border-[var(--color-line)]" : ""} ${n === 2 ? "max-md:border-l-0 max-md:border-t" : ""} ${n === 3 ? "max-md:border-t" : ""}`}>
          <div className="label flex items-center gap-1.5">
            {n === 0 && <span className={`inline-block h-1.5 w-1.5 rounded-full ${state ? "pulse bg-[var(--color-long)]" : "bg-[var(--color-dim)]"}`} />}
            {i.k}
          </div>
          <div className="num mt-1.5 text-2xl font-semibold">{i.v}</div>
          <div className="mt-0.5 text-xs text-[var(--color-dim)]">{i.sub}</div>
        </div>
      ))}
    </div>
  );
}

const SAMPLE = [
  "5d1c0f9a77e3b2c4a0f1e98d6b3c2a71",
  "1f8e6c2d9b4a7e03c5d18f2b6a9e4c07",
  "6a3b9e1d4c7f20a58e3b1c9d6f2a7e45",
  "3c7e1a9f5b2d8064e1c7a3f9b5d2e81c",
  "70b4e2c8a1f6d39e5b7c0a4f2e8d1b63",
  "2e9a5c1f7d3b806e4a2c9f5b1d7e3a90",
];

/** A real node's shares, or a static sample when the backend is unreachable. */
export function NoiseWall() {
  const view = usePoll<NodeView>(() => api.nodeView("a"), 4000);
  const values = view ? [...view.recentOrders.flatMap((o) => o.D.slice(18, 23)), ...view.positions.flatMap((p) => [p.pos, p.cost])].slice(0, 28) : [];
  const rows = values.length >= 6 ? values : SAMPLE;
  const doubled = [...rows, ...rows];
  return (
    <div className="relative h-[260px] overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-ink-2)]">
      <div className="absolute top-0 right-0 left-0 z-10 flex items-center justify-between border-b border-[var(--color-line)] bg-[var(--color-ink-2)]/95 px-4 py-2.5">
        <span className="label">node a · live memory</span>
        <span className="chip">{view ? <span className="pulse h-1.5 w-1.5 rounded-full bg-[var(--color-long)]" /> : null}{view ? "live" : "sample"}</span>
      </div>
      <div className="noise-scroll num space-y-1.5 px-4 pt-14 text-[12px] leading-tight text-[var(--color-mute)]">
        {doubled.map((h, i) => (
          <div key={i} className="truncate">
            <span className="mr-3 text-[var(--color-dim)]">{String(i % rows.length).padStart(2, "0")}</span>
            {h.padStart(32, "0")}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-16 bg-gradient-to-t from-[var(--color-ink-2)] to-transparent" />
    </div>
  );
}
