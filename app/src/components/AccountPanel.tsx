"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarket } from "./MarketProvider";
import { useTrader } from "./TraderProvider";
import { explorerAddr, explorerTx } from "@/lib/chain";
import { short, usdc } from "@/lib/format";

type Msg = { ok: boolean; text: string; href?: string } | null;

function Note({ m }: { m: Msg }) {
  if (!m) return null;
  return (
    <div className={`mt-2 rounded-md px-2.5 py-1.5 text-xs break-words ${m.ok ? "bg-[var(--color-long)]/10 text-[var(--color-long)]" : "bg-[var(--color-short)]/10 text-[var(--color-short)]"}`}>
      {m.text}{" "}
      {m.href && (
        <a className="underline" href={m.href} target="_blank" rel="noreferrer">
          view tx
        </a>
      )}
    </div>
  );
}

/** 4-step onboarding: connect → trading key → test USDC → deposit. */
function Steps({ at }: { at: number }) {
  const steps = ["Connect", "Trading key", "Get USDC", "Deposit"];
  return (
    <ol className="mb-4 grid grid-cols-4 gap-1.5">
      {steps.map((s, i) => (
        <li key={s}>
          <div className={`h-1 rounded-full ${i < at ? "bg-[var(--color-long)]" : i === at ? "bg-[var(--color-accent)]" : "bg-[var(--color-line-2)]"}`} />
          <div className={`mt-1.5 text-[10.5px] ${i === at ? "text-[var(--color-text)]" : "text-[var(--color-dim)]"}`}>{s}</div>
        </li>
      ))}
    </ol>
  );
}

export function AccountPanel() {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const { config } = useMarket();
  const t = useTrader();
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const [dep, setDep] = useState("500");
  const [wd, setWd] = useState("50");
  const [msg, setMsg] = useState<Msg>(null);
  const cluster = config?.cluster ?? "devnet";
  const dec = config?.mintDecimals ?? 6;
  const toBase = (s: string) => BigInt(Math.round(Number(s) * 10 ** dec));

  const act = async (fn: () => Promise<string>, done: string) => {
    setMsg(null);
    try {
      const sig = await fn();
      setMsg({ ok: true, text: done, href: sig ? explorerTx(sig, cluster) : undefined });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  if (!connected) {
    return (
      <section className="panel p-4">
        <div className="label mb-3">Account</div>
        <Steps at={0} />
        <p className="mb-4 text-sm leading-relaxed text-[var(--color-mute)]">Connect any Solana wallet on devnet. Phantom, Solflare and Backpack are detected automatically.</p>
        <button className="btn btn-primary w-full py-2.5" onClick={() => setVisible(true)}>
          Connect wallet
        </button>
      </section>
    );
  }

  if (!t.tradingKey) {
    return (
      <section className="panel p-4">
        <div className="label mb-3">Account</div>
        <Steps at={1} />
        <p className="mb-2 text-sm leading-relaxed text-[var(--color-mute)]">
          Ript trades from a separate <b className="text-[var(--color-text)]">pseudonymous trading key</b>. It owns your trading account and signs orders, so
          trading needs no wallet pop-ups.
        </p>
        <p className="mb-4 text-xs leading-relaxed text-[var(--color-dim)]">Your wallet signs one message to create it. The same wallet always recreates the same key, on any device.</p>
        <button className="btn btn-primary w-full py-2.5" disabled={!!t.busy} onClick={() => act(async () => (await t.createKey(), ""), "Trading key ready.")}>
          {t.busy ?? "Create trading key"}
        </button>
        <Note m={msg?.ok ? null : msg} />
      </section>
    );
  }

  const tk = t.tradingKey.publicKey.toBase58();
  const hasCollateral = !!t.collateral && t.collateral > 0n;
  const step = hasCollateral ? 4 : t.walletUsdc > 0n ? 3 : 2;

  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="label">Account</div>
        <button className="text-[11px] text-[var(--color-mute)] hover:text-[var(--color-text)]" onClick={() => void t.refresh()}>
          ↻ refresh
        </button>
      </div>
      {step < 4 && <Steps at={step} />}

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-ink-2)] p-3">
          <div className="label">Collateral</div>
          <div className="num mt-1 text-lg font-semibold">{usdc(t.collateral, dec)}</div>
          <div className="text-[10.5px] text-[var(--color-dim)]">USDC · public on chain</div>
        </div>
        <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-ink-2)] p-3">
          <div className="label">Wallet USDC</div>
          <div className="num mt-1 text-lg">{usdc(t.walletUsdc, dec)}</div>
          <div className="num text-[10.5px] text-[var(--color-dim)]">{t.walletSol.toFixed(3)} SOL</div>
        </div>
      </div>

      {config?.faucet && (
        <button className={`btn mt-3 w-full ${step === 2 ? "btn-primary" : ""}`} disabled={!!t.busy} onClick={() => act(t.faucet, "1,000 test USDC sent to your wallet.")}>
          Get 1,000 test USDC
        </button>
      )}

      <div className="seg mt-4">
        <button data-on={tab === "deposit"} onClick={() => setTab("deposit")}>
          Deposit
        </button>
        <button data-on={tab === "withdraw"} onClick={() => setTab("withdraw")}>
          Withdraw
        </button>
      </div>

      {tab === "deposit" ? (
        <div className="mt-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input className="input pr-14" value={dep} onChange={(e) => setDep(e.target.value)} inputMode="decimal" aria-label="Deposit amount" />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-[var(--color-dim)]">USDC</span>
            </div>
            <button className={`btn whitespace-nowrap ${step === 3 ? "btn-primary" : ""}`} disabled={!!t.busy || !(Number(dep) > 0)} onClick={() => act(() => t.deposit(toBase(dep)), `Deposited ${dep} USDC.`)}>
              Public deposit
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-[var(--color-warn)]/90">
            Public: USDC moves wallet → trading key on chain, so the two are linked. Unlinked deposits (Helius anonymous Rings) are on the roadmap.
          </p>
        </div>
      ) : (
        <div className="mt-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input className="input pr-14" value={wd} onChange={(e) => setWd(e.target.value)} inputMode="decimal" aria-label="Withdraw amount" />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-[var(--color-dim)]">USDC</span>
            </div>
            <button className="btn whitespace-nowrap" disabled={!!t.busy || !(Number(wd) > 0) || !t.collateral} onClick={() => act(() => t.withdraw(toBase(wd)), `Withdrew ${wd} USDC.`)}>
              Withdraw to wallet
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-[var(--color-mute)]">
            Margin-checked before the settlement key signs. Hackathon fallback: the sequencer rebuilds this account&apos;s position for the check. Arcium MPC
            replaces it.
          </p>
        </div>
      )}

      {t.busy && <div className="mt-2 text-xs text-[var(--color-accent)]">{t.busy}…</div>}
      <Note m={msg} />

      <div className="mt-4 flex items-center justify-between border-t border-[var(--color-line)] pt-3 text-[11px] text-[var(--color-dim)]">
        <span>
          key{" "}
          <a className="num text-[var(--color-mute)] underline decoration-dotted hover:text-[var(--color-text)]" href={explorerAddr(tk, cluster)} target="_blank" rel="noreferrer">
            {short(tk, 5)}
          </a>{" "}
          · <span className="num">{t.tradingSol.toFixed(3)}</span> SOL fees
        </span>
        <button className="hover:text-[var(--color-mute)]" onClick={t.resetKey}>
          forget on this device
        </button>
      </div>
    </section>
  );
}
