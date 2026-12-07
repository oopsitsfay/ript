"use client";

import { useMarket } from "./MarketProvider";
import { lotsToSol, usd } from "@/lib/format";
import type { BatchResult } from "@/lib/api";
import { buildGrid } from "@ript/shares";

/** Aggregate demand D (buy, cumulative from above) and supply S per tick, with the clearing tick. */
function DepthChart({ r }: { r: BatchResult }) {
  const D = r.D.map(Number);
  const S = r.S.map(Number);
  const max = Math.max(1, ...D, ...S);
  const W = 600;
  const H = 150;
  const n = D.length;
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (v: number) => H - (v / max) * (H - 8);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const ticks = buildGrid(BigInt(r.p0));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full" role="img" aria-label={`Depth for batch ${r.batchId}`}>
        <path d={`${path(D)} L${W},${H} L0,${H} Z`} fill="var(--color-long)" opacity={0.12} />
        <path d={`${path(S)} L${W},${H} L0,${H} Z`} fill="var(--color-short)" opacity={0.12} />
        <path d={path(D)} fill="none" stroke="var(--color-long)" strokeWidth={2} />
        <path d={path(S)} fill="none" stroke="var(--color-short)" strokeWidth={2} />
        {r.iStar >= 0 && (
          <>
            <line x1={x(r.iStar)} x2={x(r.iStar)} y1={0} y2={H} stroke="var(--color-text)" strokeDasharray="3 3" />
            <circle cx={x(r.iStar)} cy={y(Number(r.V))} r={4} fill="var(--color-text)" />
          </>
        )}
        <text x={0} y={H + 14} fontSize={11} fill="var(--color-mute)">
          {usd(ticks[0]!)}
        </text>
        <text x={W / 2} y={H + 14} fontSize={11} fill="var(--color-mute)" textAnchor="middle">
          {usd(ticks[20]!)}
        </text>
        <text x={W} y={H + 14} fontSize={11} fill="var(--color-mute)" textAnchor="end">
          {usd(ticks[40]!)}
        </text>
      </svg>
      <div className="mt-1 flex gap-4 text-[11px] text-[var(--color-mute)]">
        <span>
          <span className="text-[var(--color-long)]">■</span> buy depth D (lots)
        </span>
        <span>
          <span className="text-[var(--color-short)]">■</span> sell depth S (lots)
        </span>
        <span>max {lotsToSol(BigInt(max))} SOL</span>
      </div>
    </div>
  );
}

const statusCls: Record<string, string> = {
  cleared: "text-[var(--color-long)]",
  "no-trade": "text-[var(--color-mute)]",
  expired: "text-[var(--color-warn)]",
  rejected: "text-[var(--color-short)]",
};

export function BatchFeed() {
  const { results, lastCleared, state, funding } = useMarket();
  const traded = lastCleared && BigInt(lastCleared.V) > 0n;
  const commit = state?.engine.lastCommit;
  return (
    <section className="panel p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="label">Batch feed · public</div>
        <div className="text-[11px] text-[var(--color-mute)]">
          everyone sees only price, volume and total depth{commit ? ` · committed on chain through batch ${commit.end}` : ""}
        </div>
      </div>
      {lastCleared && (
        <div className="mb-3 grid grid-cols-3 gap-3">
          <div>
            <div className="label">Last clearing price</div>
            <div className="num text-lg">{traded ? usd(BigInt(lastCleared.price), 4) : "—"}</div>
          </div>
          <div>
            <div className="label">Volume</div>
            <div className="num text-lg">{lotsToSol(lastCleared.V)} SOL</div>
          </div>
          <div>
            <div className="label">Batch</div>
            <div className="num text-lg">#{lastCleared.batchId}</div>
          </div>
        </div>
      )}
      {lastCleared ? <DepthChart r={lastCleared} /> : <p className="text-sm text-[var(--color-mute)]">No batch with 3+ orders yet.</p>}
      <div className="mt-4 max-h-56 overflow-y-auto">
        <table className="num w-full text-xs">
          <thead className="sticky top-0 bg-[var(--color-panel)] text-left text-[var(--color-mute)]">
            <tr>
              <th className="py-1 font-normal">batch</th>
              <th className="font-normal">status</th>
              <th className="font-normal">orders</th>
              <th className="text-right font-normal">price</th>
              <th className="text-right font-normal">volume</th>
            </tr>
          </thead>
          <tbody>
            {results.slice(0, 40).map((r) => (
              <tr key={r.batchId} className="border-t border-[var(--color-line)]">
                <td className="py-1">#{r.batchId}</td>
                <td className={statusCls[r.status]}>{r.status}</td>
                <td>{r.orderCount}</td>
                <td className="text-right">{r.status === "cleared" && r.iStar >= 0 && BigInt(r.V) > 0n ? usd(BigInt(r.price), 4) : "—"}</td>
                <td className="text-right">{r.status === "cleared" ? `${lotsToSol(r.V)} SOL` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {funding[0] && (
        <p className="mt-2 text-[11px] text-[var(--color-mute)]">
          Funding #{funding[0].fundingId}: {(Number(funding[0].fundingPpm) / 1e4).toFixed(3)}% ({Number(funding[0].fundingPpm) > 0 ? "longs pay shorts" : "shorts pay longs"})
        </p>
      )}
    </section>
  );
}
