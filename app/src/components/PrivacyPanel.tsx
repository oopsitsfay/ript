"use client";

const PRIVATE = [
  ["Side, size, limit", "split into 3 random shares in your browser"],
  ["Position, entry, PnL", "only as shares; added up only in your browser"],
  ["Liquidation price", "never published; only a yes/no per account leaves the check"],
];

const PUBLIC = [
  ["Clearing price, volume", "one price per batch"],
  ["Total depth per tick", "only once a batch has 3+ orders"],
  ["Collateral per trading key", "deposits and withdrawals are on chain"],
  ["That a trading key sent an order", "not what the order was"],
  ["Which trading key was liquidated, and when", "not its size or price"],
];

const LAYERS = [
  "Money in and out: Helius Privacy Rings unlink your wallet from your trading key.",
  "Orders and positions: split across three nodes, each moving into a Phala TEE on its own operator.",
  "Margin and liquidations: Arcium MPC checks the shares and returns one bit per account.",
  "Privacy holds as long as one of the three nodes is honest.",
];

export function PrivacyPanel({ bare = false }: { bare?: boolean }) {
  return (
    <section className={bare ? "p-4 text-xs" : "panel p-4 text-xs"}>
      <div className="label mb-2">Private</div>
      <ul className="mb-4 space-y-1.5">
        {PRIVATE.map(([a, b]) => (
          <li key={a}>
            <span className="mr-1 text-[var(--color-long)]">●</span>
            <b>{a}</b> <span className="text-[var(--color-mute)]">· {b}</span>
          </li>
        ))}
      </ul>
      <div className="label mb-2">Public</div>
      <ul className="mb-4 space-y-1.5">
        {PUBLIC.map(([a, b]) => (
          <li key={a}>
            <span className="mr-1 text-[var(--color-mute)]">○</span>
            <b>{a}</b> <span className="text-[var(--color-mute)]">· {b}</span>
          </li>
        ))}
      </ul>
      <div className="label mb-2">The three layers</div>
      <ul className="list-disc space-y-1 pl-4 text-[var(--color-mute)]">
        {LAYERS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </section>
  );
}
