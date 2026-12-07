"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMarket } from "../MarketProvider";
import { DepthChart } from "../BatchFeed";
import { lotsToSol, usd } from "@/lib/format";

const RANGES = [
  { k: "5m", ms: 5 * 60_000 },
  { k: "15m", ms: 15 * 60_000 },
  { k: "1h", ms: 60 * 60_000 },
] as const;

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 800, h: 360 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Nice round step for ~5 gridlines. */
function niceStep(span: number): number {
  const raw = span / 5;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

function LineChart({ rangeMs }: { rangeMs: number }) {
  const { marks, results } = useMarket();
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(t);
  }, []);

  const PAD = { l: 8, r: 68, t: 14, b: 24 };
  // zoom to the data we have when it covers less than the chosen range
  const firstT = marks.length ? marks[0]![0] : now - rangeMs;
  const t0 = Math.max(now - rangeMs, Math.min(firstT, now - 60_000));
  const spanMs = now - t0;
  const pts = useMemo(() => marks.filter(([t]) => t >= t0).map(([t, m]) => [t, Number(m) / 1e6] as const), [marks, t0]);
  const prints = useMemo(
    () =>
      results
        .filter((r) => r.status === "cleared" && BigInt(r.V) > 0n && r.closedAt >= t0)
        .map((r) => ({ t: r.closedAt, p: Number(r.price) / 1e6, v: Number(r.V), id: r.batchId })),
    [results, t0],
  );

  const all = [...pts.map(([, p]) => p), ...prints.map((x) => x.p)];
  if (!all.length) {
    return (
      <div ref={ref} className="grid h-full place-items-center text-sm text-[var(--color-dim)]">
        Waiting for price ticks…
      </div>
    );
  }
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const padY = Math.max((hi - lo) * 0.15, hi * 0.0008);
  lo -= padY;
  hi += padY;
  const iw = Math.max(10, w - PAD.l - PAD.r);
  const ih = Math.max(10, h - PAD.t - PAD.b);
  const x = (t: number) => PAD.l + ((t - t0) / spanMs) * iw;
  const y = (p: number) => PAD.t + (1 - (p - lo) / (hi - lo)) * ih;
  const line = pts.map(([t, p], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const area = pts.length ? `${line} L${x(pts[pts.length - 1]![0]).toFixed(1)},${PAD.t + ih} L${x(pts[0]![0]).toFixed(1)},${PAD.t + ih} Z` : "";
  const step = niceStep(hi - lo);
  const grid: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) grid.push(v);
  const decimals = step < 0.01 ? 4 : step < 1 ? 2 : 0;
  const nTicks = w < 520 ? 3 : 5;
  const xTicks = Array.from({ length: nTicks }, (_, i) => t0 + (spanMs * (i + 0.5)) / nTicks);
  const last = pts[pts.length - 1];
  const maxV = Math.max(1, ...prints.map((p) => p.v));

  // hover: nearest mark point
  const hp = hover !== null && pts.length ? pts.reduce((best, p) => (Math.abs(x(p[0]) - hover) < Math.abs(x(best[0]) - hover) ? p : best)) : null;
  const hprint = hover !== null ? prints.find((p) => Math.abs(x(p.t) - hover) < 6) : undefined;

  return (
    <div ref={ref} className="relative h-full w-full select-none">
      <svg
        width={w}
        height={h}
        className="block"
        onMouseMove={(e) => setHover(e.clientX - e.currentTarget.getBoundingClientRect().left)}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label="SOL-PERP mark price and batch clearing prices"
      >
        <defs>
          <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {grid.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={PAD.l + iw} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeDasharray="2 4" />
            <text x={PAD.l + iw + 8} y={y(v) + 4} fontSize={10.5} fill="var(--color-dim)" className="num">
              {v.toFixed(decimals)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={h - 6} fontSize={10.5} fill="var(--color-dim)" textAnchor="middle" className="num">
            {hhmm(t)}
          </text>
        ))}
        {area && <path d={area} fill="url(#area)" />}
        {line && <path d={line} fill="none" stroke="var(--color-accent)" strokeWidth={1.8} strokeLinejoin="round" />}
        {prints.map((p) => (
          <circle key={p.id} cx={x(p.t)} cy={y(p.p)} r={2.5 + 4 * Math.sqrt(p.v / maxV)} fill="var(--color-text)" fillOpacity={0.85} stroke="var(--color-ink)" strokeWidth={1.5} />
        ))}
        {last && (
          <g>
            <line x1={PAD.l} x2={PAD.l + iw} y1={y(last[1])} y2={y(last[1])} stroke="var(--color-accent)" strokeOpacity={0.5} strokeDasharray="3 3" />
            <rect x={PAD.l + iw + 2} y={y(last[1]) - 10} width={PAD.r - 4} height={20} rx={4} fill="var(--color-accent)" />
            <text x={PAD.l + iw + 8} y={y(last[1]) + 4} fontSize={11} fontWeight={600} fill="#0a0716" className="num">
              {last[1].toFixed(2)}
            </text>
            <circle cx={x(last[0])} cy={y(last[1])} r={3.5} fill="var(--color-accent)" className="pulse" />
          </g>
        )}
        {hp && (
          <g pointerEvents="none">
            <line x1={x(hp[0])} x2={x(hp[0])} y1={PAD.t} y2={PAD.t + ih} stroke="var(--color-mute)" strokeOpacity={0.5} />
            <circle cx={x(hp[0])} cy={y(hp[1])} r={3.5} fill="var(--color-text)" />
          </g>
        )}
      </svg>
      {hp && (
        <div className="pointer-events-none absolute top-2 left-3 rounded-md border border-[var(--color-line-2)] bg-[var(--color-panel-2)]/95 px-2.5 py-1.5 text-[11px]">
          <div className="num text-[var(--color-mute)]">{new Date(hp[0]).toLocaleTimeString()}</div>
          <div className="num">mark {usd(hp[1], 4)}</div>
          {hprint && (
            <div className="num text-[var(--color-text)]">
              batch #{hprint.id}: {lotsToSol(BigInt(hprint.v))} SOL @ {usd(hprint.p, 4)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PriceChart() {
  const { lastCleared } = useMarket();
  const [view, setView] = useState<"price" | "depth">("price");
  const [range, setRange] = useState<(typeof RANGES)[number]>(RANGES[1]);
  return (
    <section className="panel flex h-[440px] flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--color-line)] px-4 py-2.5">
        <div className="seg w-auto">
          <button data-on={view === "price"} onClick={() => setView("price")}>
            Price
          </button>
          <button data-on={view === "depth"} onClick={() => setView("depth")}>
            Last batch depth
          </button>
        </div>
        {view === "price" && (
          <div className="flex gap-1 text-xs">
            {RANGES.map((r) => (
              <button
                key={r.k}
                onClick={() => setRange(r)}
                className={`num rounded-md px-2 py-1 ${range.k === r.k ? "bg-[var(--color-panel-2)] text-[var(--color-text)]" : "text-[var(--color-mute)] hover:text-[var(--color-text)]"}`}
              >
                {r.k}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-4 text-[11px] text-[var(--color-mute)]">
          {view === "price" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded bg-[var(--color-accent)]" /> mark
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--color-text)]" /> batch clearing price (size = volume)
              </span>
            </>
          ) : (
            <span>public after each batch: total buy and sell depth per tick</span>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 p-2">
        {view === "price" ? (
          <LineChart rangeMs={range.ms} />
        ) : lastCleared ? (
          <div className="px-2 pt-2">
            <DepthChart r={lastCleared} />
          </div>
        ) : (
          <div className="grid h-full place-items-center text-sm text-[var(--color-dim)]">No batch with 3+ orders yet.</div>
        )}
      </div>
    </section>
  );
}
