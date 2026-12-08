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

/** Last hour of the SOL mark as a small area chart. */
function MarkChart({ marks }: { marks: [number, string][] }) {
  const W = 1000;
  const H = 180;
  if (marks.length < 2) return <div className="grid h-[180px] place-items-center text-sm text-[var(--color-dim)]">Loading price history…</div>;
  const pts = marks.map(([t, m]) => [t, Number(m) / 1e6] as const);
  const t0 = pts[0]![0];
  const t1 = pts[pts.length - 1]![0];
  const ps = pts.map((p) => p[1]);
  const lo = Math.min(...ps);
  const hi = Math.max(...ps);
  const pad = Math.max((hi - lo) * 0.15, hi * 0.0005);
  const x = (t: number) => ((t - t0) / Math.max(t1 - t0, 1)) * W;
  const y = (p: number) => H - 8 - ((p - (lo - pad)) / (hi - lo + 2 * pad)) * (H - 16);
  const line = pts.map(([t, p], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[180px] w-full" role="img" aria-label="SOL mark price, last hour">
          <defs>
            <linearGradient id="markArea" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#markArea)" />
          <path d={line} fill="none" stroke="var(--color-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        <span className="num absolute top-0 right-0 text-[11px] text-[var(--color-dim)]">{usd(hi, 2)}</span>
        <span className="num absolute right-0 bottom-0 text-[11px] text-[var(--color-dim)]">{usd(lo, 2)}</span>
      </div>
      <div className="num mt-2 flex justify-between text-[11px] text-[var(--color-dim)]">
        <span>{hhmm(t0)}</span>
        <span>{hhmm(t0 + (t1 - t0) / 2)}</span>
        <span>{hhmm(t1)}</span>
      </div>
    </div>
  );
}

export function LiveStats() {
  const state = usePoll<SeqState>(api.state, 3000);
  const batches = usePoll<BatchResult[]>(() => api.batches(60), 5000);
  const marks = usePoll<[number, string][]>(() => api.marks(Date.now() - 60 * 60_000), 10_000) ?? [];
  const cleared = batches?.filter((b) => b.status === "cleared" && BigInt(b.V) > 0n) ?? [];
  const last = cleared[0];
  const nodes = state?.nodes ?? [];
  const nodesUp = nodes.filter((n) => n.ok).length;
  const first = marks.length ? Number(marks[0]![1]) : null;
  const change = first && state?.mark ? ((Number(state.mark) - first) / first) * 100 : null;
  const live = !!state;

  const boxes = [
    {
      k: "Current auction",
      v: state ? `#${state.engine.openBatch.toLocaleString("en-US")}` : "—",
      d: "Orders are collected for one second, then the whole batch fills at a single price. This counter is the batch open right now.",
    },
    {
      k: "Last clearing price",
      v: last ? usd(BigInt(last.price), 2) : "—",
      d: last
        ? `The one price every order in batch #${last.batchId.toLocaleString("en-US")} filled at. Only batch totals are published, never single orders.`
        : "No batch has matched recently. A batch needs at least three orders before its totals are published.",
    },
    {
      k: "Share nodes",
      v: state ? `${nodesUp} / 3` : "—",
      d: "Every order is split across these three nodes. Each holds a random share and cannot read an order on its own.",
      extra: (
        <div className="mt-3 flex gap-2">
          {(nodes.length ? nodes : [{ node: "a", ok: false }, { node: "b", ok: false }, { node: "c", ok: false }]).map((n) => (
            <span key={n.node} className="chip num">
              <span className={`h-1.5 w-1.5 rounded-full ${n.ok ? "bg-[var(--color-long)]" : "bg-[var(--color-dim)]"}`} /> node {n.node}
            </span>
          ))}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="panel p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="label">SOL-PERP mark price</div>
            <div className="mt-1.5 flex items-baseline gap-3">
              <span className="num text-4xl font-semibold">{state?.mark ? usd(BigInt(state.mark), 2) : "—"}</span>
              {change !== null && (
                <span className={`num text-sm ${change >= 0 ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}`}>
                  {change >= 0 ? "+" : ""}
                  {change.toFixed(2)}% <span className="text-[var(--color-dim)]">1h</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--color-dim)]">From the Pyth SOL/USD feed. Every batch builds its price grid around it.</p>
          </div>
          <span className="chip">
            <span className={`h-1.5 w-1.5 rounded-full ${live ? "pulse bg-[var(--color-long)]" : "bg-[var(--color-dim)]"}`} />
            {live ? "Live on Solana devnet" : "Connecting to devnet…"}
          </span>
        </div>
        <div className="mt-5">
          <MarkChart marks={marks} />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {boxes.map((b) => (
          <div key={b.k} className="panel p-5">
            <div className="label">{b.k}</div>
            <div className="num mt-1.5 text-2xl font-semibold">{b.v}</div>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-mute)]">{b.d}</p>
            {b.extra}
          </div>
        ))}
      </div>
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
