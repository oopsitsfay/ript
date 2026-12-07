"use client";

/** Public market data: config, open batch, mark price, batch results, sequencer state. */

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type BatchResult, type Liquidation, type PublicBatch, type SeqConfig, type SeqState } from "@/lib/api";

export interface FundingEvent {
  fundingId: number;
  fundingPpm: string;
  mark: string;
  avgClearing: string;
  oracle: string;
  ts: number;
}

export interface CommitEvent {
  start: number;
  end: number;
  signature: string;
  ts: number;
}

interface Market {
  config: SeqConfig | null;
  error: string | null;
  batch: PublicBatch | null;
  mark: bigint | null;
  results: BatchResult[];
  lastCleared: BatchResult | null;
  state: SeqState | null;
  funding: FundingEvent[];
  commits: CommitEvent[];
  liquidations: Liquidation[];
  /** mark price history: [time ms, micro-USD] */
  marks: [number, bigint][];
  wsConnected: boolean;
  /** called with each new batch result */
  onResult: (fn: (r: BatchResult) => void) => () => void;
}

const Ctx = createContext<Market | null>(null);

export function useMarket(): Market {
  const m = useContext(Ctx);
  if (!m) throw new Error("useMarket outside MarketProvider");
  return m;
}

export function MarketProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<SeqConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [batch, setBatch] = useState<PublicBatch | null>(null);
  const [mark, setMark] = useState<bigint | null>(null);
  const [results, setResults] = useState<BatchResult[]>([]);
  const [state, setState] = useState<SeqState | null>(null);
  const [funding, setFunding] = useState<FundingEvent[]>([]);
  const [commits, setCommits] = useState<CommitEvent[]>([]);
  const [liquidations, setLiquidations] = useState<Liquidation[]>([]);
  const [marks, setMarks] = useState<[number, bigint][]>([]);
  const pushMark = useCallback((t: number, m: bigint) => {
    setMark(m);
    setMarks((prev) => {
      const last = prev[prev.length - 1];
      if (last && t - last[0] < 1000) return prev;
      const next = [...prev, [t, m] as [number, bigint]];
      return next.length > 3600 ? next.slice(next.length - 3600) : next;
    });
  }, []);
  const [wsConnected, setWsConnected] = useState(false);
  const listeners = useRef(new Set<(r: BatchResult) => void>());

  const onResult = useCallback((fn: (r: BatchResult) => void) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);

  const addResult = useCallback((r: BatchResult) => {
    setResults((prev) => (prev.some((p) => p.batchId === r.batchId) ? prev : [r, ...prev].slice(0, 60)));
    for (const fn of listeners.current) fn(r);
  }, []);

  // config + initial snapshot, retried until the sequencer answers
  useEffect(() => {
    let stop = false;
    const load = async () => {
      while (!stop) {
        try {
          const [c, b, h, s, l] = await Promise.all([api.config(), api.batch(), api.batches(40), api.state(), api.liquidations(30).catch(() => [])]);
          if (stop) return;
          setConfig(c);
          setBatch(b);
          setResults(h);
          setState(s);
          setLiquidations(l);
          api
            .marks()
            .then((ms) => setMarks(ms.map(([t, m]) => [t, BigInt(m)] as [number, bigint])))
            .catch(() => undefined);
          if (s.mark) setMark(BigInt(s.mark));
          setError(null);
          return;
        } catch (e) {
          setError(`sequencer unreachable: ${(e as Error).message}`);
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    };
    void load();
    return () => {
      stop = true;
    };
  }, []);

  // live feed
  useEffect(() => {
    if (!config) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      ws = new WebSocket(api.wsUrl());
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) retry = setTimeout(connect, 2000);
      };
      ws.onmessage = (m) => {
        const e = JSON.parse(String(m.data)) as Record<string, unknown> & { type: string };
        switch (e.type) {
          case "hello":
            setBatch(e.batch as PublicBatch);
            if (e.mark) setMark(BigInt(e.mark as string));
            break;
          case "batch_open":
            // ticks come from /batch (the event carries only id, p0, close time)
            void api.batch().then(setBatch).catch(() => undefined);
            break;
          case "rollover":
          case "order":
            setBatch((b) =>
              b && b.batchId === e.batchId
                ? { ...b, orderCount: (e.orderCount as number) ?? b.orderCount, closesAt: (e.closesAt as number) ?? b.closesAt }
                : b,
            );
            break;
          case "batch_result": {
            const { type: _t, ts: _ts, ...r } = e;
            addResult(r as unknown as BatchResult);
            break;
          }
          case "mark":
            if (e.mark) pushMark((e.ts as number) ?? Date.now(), BigInt(e.mark as string));
            break;
          case "funding":
            setFunding((f) => [e as unknown as FundingEvent, ...f].slice(0, 20));
            break;
          case "liquidation": {
            const { type: _t, ts: _ts, ...l } = e;
            setLiquidations((prev) => (prev.some((p) => p.id === l.id) ? prev : [l as unknown as Liquidation, ...prev].slice(0, 30)));
            break;
          }
          case "liquidation_recorded":
            setLiquidations((prev) => prev.map((p) => (p.id === e.id ? { ...p, signature: e.signature as string } : p)));
            break;
          case "commit":
            setCommits((c) => [e as unknown as CommitEvent, ...c].slice(0, 20));
            break;
        }
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, [config, addResult, pushMark]);

  // slow poll: sequencer + node health, and a safety net for missed events
  useEffect(() => {
    if (!config) return;
    const t = setInterval(() => {
      api.state().then(setState).catch(() => undefined);
      api.liquidations(30).then(setLiquidations).catch(() => undefined);
      if (!wsConnected) {
        api.batch().then(setBatch).catch(() => undefined);
        api.batches(40).then((h) => h.forEach(addResult)).catch(() => undefined);
      }
    }, 4000);
    return () => clearInterval(t);
  }, [config, wsConnected, addResult]);

  const lastCleared = results.find((r) => r.status === "cleared") ?? null;

  return (
    <Ctx.Provider value={{ config, error, batch, mark, results, lastCleared, state, funding, commits, liquidations, marks, wsConnected, onResult }}>
      {children}
    </Ctx.Provider>
  );
}
