/** Sequencer HTTP API (public data, ciphertext relays). */

export const SEQUENCER_URL = (process.env.NEXT_PUBLIC_SEQUENCER_URL ?? "http://localhost:8080").replace(/\/$/, "");

export function rpcUrlFor(cluster: string): string {
  if (process.env.NEXT_PUBLIC_RPC_URL) return process.env.NEXT_PUBLIC_RPC_URL;
  return cluster === "devnet" ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899";
}

export interface SeqConfig {
  cluster: string;
  programId: string;
  mint: string;
  mintDecimals: number;
  settlementAuthority: string;
  nodes: { id: "a" | "b" | "c"; signKey: string; boxKey: string }[];
  batchMs: number;
  minOrders: number;
  faucet: boolean;
}

export interface PublicBatch {
  batchId: number;
  p0: string;
  ticks: string[];
  closesAt: number;
  orderCount: number;
  minOrders: number;
}

export interface BatchResult {
  batchId: number;
  status: "cleared" | "no-trade" | "expired" | "rejected";
  orderCount: number;
  p0: string;
  iStar: number;
  price: string;
  V: string;
  rB: string;
  rS: string;
  D: string[];
  S: string[];
  dust: string;
  reason?: string;
  closedAt: number;
}

export interface Receipt {
  domain: string;
  batchId: number;
  orderId: string;
  ciphertextsHash: string;
  seq: number;
  ts: number;
}

export interface NodeView {
  node: string;
  lastBatch: number;
  accounts: number;
  recentOrders: { batchId: number; account: string; D: string[]; S: string[] }[];
  positions: { account: string; pos: string; cost: string }[];
}

export interface SeqState {
  cluster: string;
  engine: {
    openBatch: number;
    lastAppliedBatch: number;
    backstop: { pos: string; cost: string };
    fundingId: number;
    liquidations?: { checker: string; every: number; count: number };
    uncommitted: { start: number; count: number };
    lastCommit: { start: number; end: number; signature: string; at: number } | null;
    halted: string | null;
  };
  oracle: { source: string; override: string | null; oracle: string | null; publishTime: number | null; error: string | null };
  mark: string | null;
  nodes: { ok: boolean; node: string; lastBatch?: number; error?: string }[];
}

/** Public liquidation record: account id and batch only, never size, entry or liquidation price. */
export interface Liquidation {
  id: number;
  account: string;
  batchId: number;
  mark: string;
  checker: string;
  at: number;
  signature?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit, timeoutMs = 8_000): Promise<T> {
  const res = await fetch(`${SEQUENCER_URL}${path}`, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? String(body);
    throw new ApiError(res.status, msg);
  }
  return body as T;
}

export const api = {
  config: () => call<SeqConfig>("/config"),
  batch: () => call<PublicBatch>("/batch"),
  batches: (limit = 30) => call<BatchResult[]>(`/batches?limit=${limit}`),
  state: () => call<SeqState>("/state"),
  marks: (since = 0) => call<[number, string][]>(`/marks?since=${since}`),
  liquidations: (limit = 30) => call<Liquidation[]>(`/liquidations?limit=${limit}`),
  nodeView: (node: string) => call<NodeView>(`/node-view/${node}`),
  order: (o: unknown) => call<{ receipt: Receipt; signature: string }>("/order", { method: "POST", body: JSON.stringify(o) }),
  shares: (node: string, req: unknown) => call<{ epk: string; nonce: string; ct: string }>(`/shares/${node}`, { method: "POST", body: JSON.stringify(req) }),
  withdraw: (req: unknown) =>
    call<{ signature: string; amount: string; nonce: string; settlementAuthority: string }>("/withdraw", { method: "POST", body: JSON.stringify(req) }, 15_000),
  faucet: (wallet: string) => call<{ signature: string; usdc: number; sol: number }>("/faucet", { method: "POST", body: JSON.stringify({ wallet }) }, 30_000),
  wsUrl: () => `${SEQUENCER_URL.replace(/^http/, "ws")}/ws`,
};
