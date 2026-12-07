"use client";

import { useMemo, useState } from "react";
import { COST_SCALE, describePosition, maxOrderLots, MAX_LEVERAGE, SCALE, usdToMicro, type Order } from "@ript/shares";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { statusOf } from "./ReceiptsPanel";
import { lotsToSol, usd } from "@/lib/format";

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="text-[var(--color-mute)]">{k}</span>
      <span className="num text-right">{children}</span>
    </div>
  );
}

const LEV_MARKS = [1, 2, 5, 10];

export function TradePanel() {
  const { mark, batch, config } = useMarket();
  const t = useTrader();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<"market" | "limit">("market");
  const [margin, setMargin] = useState("100");
  const [lev, setLev] = useState(5);
  const [limit, setLimit] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const dec = config?.mintDecimals ?? 6;
  const collateralMicro = t.collateral !== null ? (t.collateral * 1_000_000n) / 10n ** BigInt(dec) : 0n;
  const collateralUsd = Number(collateralMicro) / 1e6;
  const lots = useMemo(() => {
    if (!mark || !(Number(margin) > 0)) return 0n;
    return (usdToMicro(Number(margin)) * BigInt(lev) * 100n) / mark;
  }, [mark, margin, lev]);
  const maxLots = mark ? maxOrderLots(collateralMicro, mark, MAX_LEVERAGE) : 0n;
  const limitMicro = type === "limit" && Number(limit) > 0 ? usdToMicro(Number(limit)) : null;
  const band = batch ? { lo: BigInt(batch.ticks[0]!), hi: BigInt(batch.ticks[batch.ticks.length - 1]!) } : null;
  const long = side === "buy";

  // Estimated liquidation price after this order fills at the mark. Computed here, in this tab only.
  const estLiq = useMemo(() => {
    if (!mark || lots < 1n || collateralMicro <= 0n) return null;
    const delta = (long ? lots : -lots) * SCALE;
    const pos = (t.position?.pos ?? 0n) + delta;
    const cost = (t.position?.cost ?? 0n) + delta * mark * COST_SCALE;
    return describePosition(pos, cost, mark, collateralMicro).liquidationUsd;
  }, [mark, lots, long, t.position, collateralMicro]);

  const problem = !t.tradingKey
    ? "Create a trading key first"
    : !t.collateral || t.collateral <= 0n
      ? "Deposit collateral first"
      : lots < 1n
        ? "Size below 0.01 SOL"
        : lots > maxLots
          ? `Max ${lotsToSol(maxLots)} SOL at ${MAX_LEVERAGE}x`
          : type === "limit" && !limitMicro
            ? "Enter a limit price"
            : null;

  const submit = async () => {
    setMsg(null);
    const order: Order = { side, size: lots, limit: type === "market" ? null : limitMicro };
    try {
      const p = await t.placeOrder(order);
      setMsg({ ok: true, text: `Receipt #${p.receipt.seq} for batch ${p.receipt.batchId}${p.receiptVerified ? " · signature verified" : ""}` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  const latest = t.orders[0];
  const latestStatus = latest ? statusOf(latest) : null;
  const setPct = (pct: number) => collateralUsd > 0 && setMargin(String(Math.floor(collateralUsd * pct * 100) / 100));

  return (
    <section className="panel p-4">
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-[10px] border border-[var(--color-line)] bg-[var(--color-ink-2)] p-[3px]">
        <button
          className={`rounded-[7px] py-2 text-sm font-semibold transition ${long ? "bg-[var(--color-long)] text-[#03130d]" : "text-[var(--color-mute)] hover:text-[var(--color-text)]"}`}
          onClick={() => setSide("buy")}
        >
          Long
        </button>
        <button
          className={`rounded-[7px] py-2 text-sm font-semibold transition ${!long ? "bg-[var(--color-short)] text-[#1a0308]" : "text-[var(--color-mute)] hover:text-[var(--color-text)]"}`}
          onClick={() => setSide("sell")}
        >
          Short
        </button>
      </div>

      <div className="mb-4 flex items-center gap-4 border-b border-[var(--color-line)] text-[13px]">
        {(["market", "limit"] as const).map((k) => (
          <button
            key={k}
            className={`-mb-px border-b-2 pb-2 font-medium ${type === k ? "border-[var(--color-accent)] text-[var(--color-text)]" : "border-transparent text-[var(--color-mute)] hover:text-[var(--color-text)]"}`}
            onClick={() => setType(k)}
          >
            {k[0]!.toUpperCase() + k.slice(1)}
          </button>
        ))}
        <span className="ml-auto pb-2 text-[11px] text-[var(--color-dim)]">fills next batch</span>
      </div>

      <div className="mb-1 flex items-center justify-between">
        <label className="label" htmlFor="margin">
          Margin
        </label>
        <span className="text-[11px] text-[var(--color-dim)]">
          available <span className="num text-[var(--color-mute)]">{usd(collateralUsd)}</span>
        </span>
      </div>
      <div className="relative">
        <input id="margin" className="input pr-14" value={margin} onChange={(e) => setMargin(e.target.value)} inputMode="decimal" />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-[var(--color-dim)]">USDC</span>
      </div>
      <div className="mt-2 mb-4 grid grid-cols-4 gap-1.5">
        {[0.1, 0.25, 0.5, 1].map((p) => (
          <button key={p} className="rounded-md border border-[var(--color-line)] py-1 text-[11px] text-[var(--color-mute)] hover:border-[var(--color-line-2)] hover:text-[var(--color-text)] disabled:opacity-40" disabled={collateralUsd <= 0} onClick={() => setPct(p)}>
            {p === 1 ? "Max" : `${p * 100}%`}
          </button>
        ))}
      </div>

      <div className="mb-2 flex items-center justify-between">
        <span className="label">Leverage</span>
        <span className="num rounded-md bg-[var(--color-panel-2)] px-2 py-0.5 text-sm font-semibold">{lev}x</span>
      </div>
      <input
        className="lev w-full"
        type="range"
        min={1}
        max={Number(MAX_LEVERAGE)}
        value={lev}
        style={{ ["--p" as string]: `${((lev - 1) / (Number(MAX_LEVERAGE) - 1)) * 100}%` }}
        onChange={(e) => setLev(Number(e.target.value))}
        aria-label="Leverage"
      />
      <div className="mt-1.5 mb-4 flex justify-between">
        {LEV_MARKS.map((m) => (
          <button key={m} className={`num text-[11px] ${lev === m ? "text-[var(--color-text)]" : "text-[var(--color-dim)] hover:text-[var(--color-mute)]"}`} onClick={() => setLev(m)}>
            {m}x
          </button>
        ))}
      </div>

      {type === "limit" && (
        <div className="mb-4">
          <label className="label" htmlFor="limit">
            Limit price
          </label>
          <div className="relative mt-1">
            <input id="limit" className="input pr-12" value={limit} placeholder={mark ? (Number(mark) / 1e6).toFixed(2) : ""} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-[var(--color-dim)]">USD</span>
          </div>
          {band && (
            <p className="mt-1 text-[11px] text-[var(--color-dim)]">
              This batch prices {usd(band.lo)}–{usd(band.hi)} (±2%, 0.1% ticks).
            </p>
          )}
        </div>
      )}

      <div className="mb-4 rounded-lg border border-[var(--color-line)] bg-[var(--color-ink-2)] px-3 py-2 text-xs">
        <Row k="Size">{lotsToSol(lots)} SOL</Row>
        <Row k="Notional">{mark ? usd((lots * mark) / 100n) : "—"}</Row>
        <Row k="Est. liquidation">
          <span className={estLiq ? "text-[var(--color-warn)]" : ""}>{estLiq ? usd(estLiq) : "—"}</span>
        </Row>
        <Row k="Execution">
          <span className="font-sans text-[var(--color-mute)]">one price · rest cancelled</span>
        </Row>
      </div>

      <button
        className={`w-full rounded-[10px] py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
          problem ? "bg-[var(--color-panel-2)] text-[var(--color-mute)]" : long ? "bg-[var(--color-long)] text-[#03130d] hover:brightness-110" : "bg-[var(--color-short)] text-[#1a0308] hover:brightness-110"
        }`}
        disabled={!!problem || !!t.busy}
        onClick={submit}
      >
        {t.busy === "Sending order" ? "Encrypting & sending…" : (problem ?? `${long ? "Long" : "Short"} ${lotsToSol(lots)} SOL`)}
      </button>

      {msg && <div className={`mt-2 text-xs ${msg.ok ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}`}>{msg.text}</div>}
      {latest && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-[var(--color-line)] px-2.5 py-1.5 text-[11.5px]">
          <span className="text-[var(--color-mute)]">
            #{latest.receipt.seq} {latest.order.side === "buy" ? "Long" : "Short"} {lotsToSol(latest.order.size)} SOL
          </span>
          <span className={`text-right ${latestStatus!.cls}`}>{latestStatus!.text}</span>
        </div>
      )}

      <div className="mt-3 flex gap-2 rounded-lg bg-[var(--color-accent)]/[0.07] p-2.5 text-[11px] leading-snug text-[var(--color-mute)]">
        <svg width="14" height="14" viewBox="0 0 16 16" className="mt-px shrink-0 text-[var(--color-accent)]" aria-hidden>
          <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <span>Split into 3 random shares in this tab, one encrypted to each node. Side, size and limit never leave this page in the clear.</span>
      </div>
    </section>
  );
}
