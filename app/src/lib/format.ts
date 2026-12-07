export const usd = (micro: bigint | number | null | undefined, digits = 2): string => {
  if (micro === null || micro === undefined) return "—";
  const v = typeof micro === "bigint" ? Number(micro) / 1e6 : micro;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

export const usdc = (base: bigint | null | undefined, decimals = 6): string =>
  base === null || base === undefined
    ? "—"
    : (Number(base) / 10 ** decimals).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const lotsToSol = (lots: bigint | string): string => (Number(lots) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

export const short = (s: string, n = 4): string => (s.length > 2 * n + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);

export const signed = (v: number, digits = 2): string => `${v >= 0 ? "+" : "−"}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const ago = (ts: number): string => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;
};
