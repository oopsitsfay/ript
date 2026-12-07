"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { explorerAddr, explorerTx } from "@/lib/chain";
import { short, usdc } from "@/lib/format";

function Msg({ m }: { m: { ok: boolean; text: string; href?: string } | null }) {
  if (!m) return null;
  return (
    <div className={`mt-2 break-words text-xs ${m.ok ? "text-[var(--color-long)]" : "text-[var(--color-short)]"}`}>
      {m.text}{" "}
      {m.href && (
        <a className="underline" href={m.href} target="_blank" rel="noreferrer">
          view tx
        </a>
      )}
    </div>
  );
}

export function AccountPanel() {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const { config } = useMarket();
  const t = useTrader();
  const [dep, setDep] = useState("500");
  const [wd, setWd] = useState("50");
  const [msg, setMsg] = useState<{ ok: boolean; text: string; href?: string } | null>(null);
  const cluster = config?.cluster ?? "devnet";
  const dec = config?.mintDecimals ?? 6;
  const toBase = (s: string) => BigInt(Math.round(Number(s) * 10 ** dec));

  const act = async (fn: () => Promise<string>, done: string) => {
    setMsg(null);
    try {
      const sig = await fn();
      setMsg({ ok: true, text: done, href: explorerTx(sig, cluster) });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  if (!connected) {
    return (
      <section className="panel p-4">
        <div className="label mb-2">Account</div>
        <p className="mb-3 text-sm text-[var(--color-mute)]">Connect a Solana wallet (devnet) to trade.</p>
        <button className="btn w-full bg-[var(--color-accent)] text-white" onClick={() => setVisible(true)}>
          Connect wallet
        </button>
      </section>
    );
  }

  if (!t.tradingKey) {
    return (
      <section className="panel p-4">
        <div className="label mb-2">Account</div>
        <p className="mb-3 text-sm text-[var(--color-mute)]">
          Ript trades from a separate <b className="text-[var(--color-text)]">pseudonymous trading key</b>. It owns your trading account and signs orders, so
          trading needs no wallet pop-ups. Your wallet signs one message to create it; the same wallet always recreates the same key.
        </p>
        <button className="btn w-full bg-[var(--color-accent)] text-white" disabled={!!t.busy} onClick={() => act(async () => (await t.createKey(), ""), "")}>
          {t.busy ?? "Create trading key"}
        </button>
        <Msg m={msg?.ok ? null : msg} />
      </section>
    );
  }

  const tk = t.tradingKey.publicKey.toBase58();
  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="label">Account</div>
        <button className="text-xs text-[var(--color-mute)] underline" onClick={() => void t.refresh()}>
          refresh
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <div className="label">Wallet USDC</div>
          <div className="num">{usdc(t.walletUsdc, dec)}</div>
          <div className="num text-xs text-[var(--color-mute)]">{t.walletSol.toFixed(3)} SOL</div>
        </div>
        <div>
          <div className="label">Collateral</div>
          <div className="num">{usdc(t.collateral, dec)}</div>
          <div className="text-xs text-[var(--color-mute)]">public, on chain</div>
        </div>
      </div>
      <div className="mt-3 text-xs text-[var(--color-mute)]">
        trading key{" "}
        <a className="num underline" href={explorerAddr(tk, cluster)} target="_blank" rel="noreferrer">
          {short(tk, 6)}
        </a>{" "}
        · {t.tradingSol.toFixed(3)} SOL for fees
      </div>

      {config?.faucet && (
        <button className="btn mt-3 w-full" disabled={!!t.busy} onClick={() => act(t.faucet, "1,000 test USDC sent to your wallet.")}>
          Get 1,000 test USDC
        </button>
      )}

      <div className="mt-4">
        <div className="label mb-1">Deposit</div>
        <div className="flex gap-2">
          <input className="input" value={dep} onChange={(e) => setDep(e.target.value)} inputMode="decimal" />
          <button
            className="btn whitespace-nowrap bg-[var(--color-text)] text-[var(--color-ink)]"
            disabled={!!t.busy || !(Number(dep) > 0)}
            onClick={() => act(() => t.deposit(toBase(dep)), `Deposited ${dep} USDC.`)}
          >
            Public deposit
          </button>
        </div>
        <button className="btn mt-2 w-full border-dashed text-[var(--color-mute)]" disabled title="Phase 5">
          Unlinked deposit · roadmap (anonymous Rings)
        </button>
        <p className="mt-1 text-[11px] leading-snug text-[var(--color-warn)]">
          Public deposit: USDC moves from your wallet to your trading key on chain, so the two are linked. Helius's free ring would not fix this (it keeps sender and recipient public); anonymous Rings are on the roadmap.
        </p>
      </div>

      <div className="mt-4">
        <div className="label mb-1">Withdraw to wallet</div>
        <div className="flex gap-2">
          <input className="input" value={wd} onChange={(e) => setWd(e.target.value)} inputMode="decimal" />
          <button
            className="btn whitespace-nowrap"
            disabled={!!t.busy || !(Number(wd) > 0) || !t.collateral}
            onClick={() => act(() => t.withdraw(toBase(wd)), `Withdrew ${wd} USDC.`)}
          >
            Withdraw
          </button>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-[var(--color-mute)]">
          Margin-checked before the settlement key signs. Hackathon fallback: the sequencer rebuilds this account&apos;s position for the check, so it sees it at
          withdrawal time. Arcium MPC replaces this (roadmap).
        </p>
      </div>

      {t.busy && <div className="mt-2 text-xs text-[var(--color-accent)]">{t.busy}…</div>}
      <Msg m={msg} />
      <button className="mt-3 text-[11px] text-[var(--color-mute)] underline" onClick={t.resetKey}>
        forget trading key on this device
      </button>
    </section>
  );
}
