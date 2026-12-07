"use client";

import { useState } from "react";
import { useTrader, type PlacedOrder } from "./TraderProvider";
import { lotsToSol, short, usd } from "@/lib/format";

export function statusOf(o: PlacedOrder): { text: string; cls: string } {
  const r = o.result;
  if (!r) return { text: "waiting for batch", cls: "text-[var(--color-warn)]" };
  if (r.status === "cleared" && r.iStar >= 0) {
    const at = usd(BigInt(r.price), 4);
    if (o.filledLots === undefined) return { text: `batch cleared at ${at}`, cls: "text-[var(--color-long)]" };
    if (o.filledLots === null) return { text: `batch cleared at ${at}`, cls: "text-[var(--color-long)]" };
    const f = o.filledLots < 0n ? -o.filledLots : o.filledLots;
    if (f === 0n) return { text: `not filled (batch cleared at ${at}); unfilled size is cancelled`, cls: "text-[var(--color-warn)]" };
    const part = f < o.order.size ? `, ${lotsToSol(o.order.size - f)} SOL cancelled` : "";
    return { text: `filled ${lotsToSol(f)} SOL at ${at}${part}`, cls: "text-[var(--color-long)]" };
  }
  if (r.status === "no-trade") return { text: "no cross in this batch", cls: "text-[var(--color-mute)]" };
  return { text: `${r.status}${r.reason ? `: ${r.reason}` : ""}`, cls: "text-[var(--color-short)]" };
}

export function ReceiptsPanel({ bare = false }: { bare?: boolean }) {
  const { orders } = useTrader();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className={bare ? "p-4" : "panel p-4"}>
      <div className="label mb-3">My orders · signed receipts</div>
      {orders.length === 0 ? (
        <p className="text-sm text-[var(--color-mute)]">Orders you send appear here with the sequencer&apos;s signed receipt, issued before the batch clears.</p>
      ) : (
        <ul className="space-y-2">
          {orders.map((o) => {
            const s = statusOf(o);
            const id = o.receipt.orderId;
            return (
              <li key={id} className="rounded-lg border border-[var(--color-line)] bg-white/70 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className={o.order.side === "buy" ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}>{o.order.side === "buy" ? "Long" : "Short"}</span>{" "}
                    <span className="num">{lotsToSol(o.order.size)} SOL</span>{" "}
                    <span className="text-[var(--color-mute)]">{o.order.limit === null ? "market" : `limit ${usd(o.order.limit)}`}</span>
                    <span className="ml-2 text-[10px] text-[var(--color-mute)]">(only you know this)</span>
                  </div>
                  <span className={s.cls}>{s.text}</span>
                </div>
                <div className="num mt-1 text-[var(--color-mute)]">
                  receipt #{o.receipt.seq} · batch {o.receipt.batchId} · order {short(id, 8)} ·{" "}
                  {o.receiptVerified ? <span className="text-[var(--color-long)]">settlement signature ✓</span> : <span className="text-[var(--color-short)]">signature ✗</span>}
                </div>
                <button className="mt-1 text-[var(--color-accent)] underline" onClick={() => setOpen(open === id ? null : id)}>
                  {open === id ? "hide" : "show"} what the sequencer received
                </button>
                {open === id && (
                  <div className="num mt-2 space-y-1 break-all text-[10px] leading-relaxed text-[var(--color-mute)]">
                    {o.sealed.map((s, j) => (
                      <div key={j}>
                        <span className="text-[var(--color-text)]">to node {"abc"[j]}:</span> {s.ct.slice(0, 180)}…
                      </div>
                    ))}
                    <div className="text-[var(--color-text)]">Ciphertext only: each part opens only with one node&apos;s key, and each node gets a random share.</div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
