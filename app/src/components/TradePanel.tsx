"use client";

import { useMemo, useState } from "react";
import { maxOrderLots, MAX_LEVERAGE, usdToMicro, type Order } from "@ript/shares";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { lotsToSol, usd } from "@/lib/format";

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
  const lots = useMemo(() => {
    if (!mark || !(Number(margin) > 0)) return 0n;
    return (usdToMicro(Number(margin)) * BigInt(lev) * 100n) / mark;
  }, [mark, margin, lev]);
  const maxLots = mark ? maxOrderLots(collateralMicro, mark, MAX_LEVERAGE) : 0n;
  const limitMicro = type === "limit" && Number(limit) > 0 ? usdToMicro(Number(limit)) : null;
  const band = batch ? { lo: BigInt(batch.ticks[0]!), hi: BigInt(batch.ticks[batch.ticks.length - 1]!) } : null;

  const problem = !t.tradingKey
    ? "create a trading key first"
    : !t.collateral || t.collateral <= 0n
      ? "deposit collateral first"
      : lots < 1n
        ? "size below 0.01 SOL"
        : lots > maxLots
          ? `max ${lotsToSol(maxLots)} SOL at ${MAX_LEVERAGE}x on your collateral`
          : type === "limit" && !limitMicro
            ? "enter a limit price"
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

  const long = side === "buy";
  return (
    <section className="panel p-4">
      <div className="label mb-3">Trade SOL-PERP</div>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button
          className={`btn ${long ? "border-[var(--color-long)] bg-[var(--color-long)] text-[var(--color-ink)]" : "text-[var(--color-mute)]"}`}
          onClick={() => setSide("buy")}
        >
          Long
        </button>
        <button
          className={`btn ${!long ? "border-[var(--color-short)] bg-[var(--color-short)] text-[var(--color-ink)]" : "text-[var(--color-mute)]"}`}
          onClick={() => setSide("sell")}
        >
          Short
        </button>
      </div>
      <div className="mb-3 flex gap-4 text-sm">
        {(["market", "limit"] as const).map((k) => (
          <button key={k} className={type === k ? "font-semibold" : "text-[var(--color-mute)]"} onClick={() => setType(k)}>
            {k[0]!.toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>

      <label className="label">Margin (USDC)</label>
      <input className="input mb-3 mt-1" value={margin} onChange={(e) => setMargin(e.target.value)} inputMode="decimal" />

      <div className="flex items-center justify-between">
        <label className="label">Leverage</label>
        <span className="num text-sm">{lev}x</span>
      </div>
      <input className="mb-3 w-full accent-[var(--color-accent)]" type="range" min={1} max={Number(MAX_LEVERAGE)} value={lev} onChange={(e) => setLev(Number(e.target.value))} />

      {type === "limit" && (
        <>
          <label className="label">Limit price (USD)</label>
          <input className="input mb-1 mt-1" value={limit} placeholder={mark ? (Number(mark) / 1e6).toFixed(2) : ""} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" />
          {band && (
            <p className="mb-3 text-[11px] text-[var(--color-mute)]">
              This batch prices {usd(band.lo)}–{usd(band.hi)} (±2% in 0.1% ticks).
            </p>
          )}
        </>
      )}

      <div className="mb-3 space-y-1 rounded-lg bg-[var(--color-ink)] p-3 text-xs">
        <div className="flex justify-between">
          <span className="text-[var(--color-mute)]">Size</span>
          <span className="num">{lotsToSol(lots)} SOL</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--color-mute)]">Notional</span>
          <span className="num">{mark ? usd((lots * mark) / 100n) : "—"}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--color-mute)]">Fills at</span>
          <span>one clearing price; rest cancelled</span>
        </div>
      </div>

      <button
        className={`btn w-full py-2.5 text-[var(--color-ink)] ${long ? "bg-[var(--color-long)]" : "bg-[var(--color-short)]"}`}
        disabled={!!problem || !!t.busy}
        onClick={submit}
      >
        {t.busy === "Sending order" ? "Encrypting & sending…" : problem ?? `${long ? "Long" : "Short"} ${lotsToSol(lots)} SOL`}
      </button>
      <p className="mt-2 text-[11px] leading-snug text-[var(--color-mute)]">
        Your browser splits the order into 3 random shares and encrypts one to each node. Side, size and limit never leave this page in the clear.
      </p>
      {msg && <div className={`mt-2 text-xs ${msg.ok ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}`}>{msg.text}</div>}
    </section>
  );
}
