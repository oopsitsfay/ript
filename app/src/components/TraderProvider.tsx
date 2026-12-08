"use client";

/**
 * The trader's private state. Everything secret stays in this browser: the trading key,
 * the order before it is split, and the position (rebuilt here from 3 sealed node answers).
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { Keypair } from "@solana/web3.js";
import {
  buildAccountRequests,
  buildSignedOrder,
  buildWithdrawRequest,
  fromB64,
  openAccountShares,
  SCALE,
  verifyMessage,
  type Order,
  type SignedOrder,
} from "@ript/shares";
import { api, type BatchResult, type Receipt } from "@/lib/api";
import { buildPublicDeposit, readConfig, readTrader, sendWithdrawal, tokenBalance, type OnChainConfig } from "@/lib/chain";
import { deriveTradingKey, forgetTradingKey, loadTradingKey } from "@/lib/tradingKey";
import { useMarket } from "./MarketProvider";

export interface PlacedOrder {
  receipt: Receipt;
  receiptSignature: string;
  receiptVerified: boolean;
  order: Order;
  /** what the sequencer received: ciphertext only */
  sealed: SignedOrder["sealed"];
  result?: BatchResult;
  /** my net fill in this batch, in lots (signed), from the position change; null until known */
  filledLots?: bigint | null;
}

export interface Position {
  pos: bigint;
  cost: bigint;
  lastBatch: number;
  readAt: number;
}

interface Trader {
  chain: OnChainConfig | null;
  tradingKey: Keypair | null;
  collateral: bigint | null;
  withdrawNonce: bigint;
  walletUsdc: bigint;
  walletSol: number;
  tradingSol: number;
  position: Position | null;
  orders: PlacedOrder[];
  busy: string | null;
  createKey: () => Promise<void>;
  resetKey: () => void;
  faucet: () => Promise<string>;
  deposit: (amount: bigint) => Promise<string>;
  withdraw: (amount: bigint) => Promise<string>;
  placeOrder: (order: Order) => Promise<PlacedOrder>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<Trader | null>(null);

export function useTrader(): Trader {
  const t = useContext(Ctx);
  if (!t) throw new Error("useTrader outside TraderProvider");
  return t;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function TraderProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const { publicKey, signMessage, sendTransaction } = useWallet();
  const { config, onResult } = useMarket();
  const wallet = publicKey?.toBase58() ?? null;

  const [chain, setChain] = useState<OnChainConfig | null>(null);
  const [tradingKey, setTradingKey] = useState<Keypair | null>(null);
  const [collateral, setCollateral] = useState<bigint | null>(null);
  const [withdrawNonce, setWithdrawNonce] = useState(0n);
  const [walletUsdc, setWalletUsdc] = useState(0n);
  const [walletSol, setWalletSol] = useState(0);
  const [tradingSol, setTradingSol] = useState(0);
  const [position, setPosition] = useState<Position | null>(null);
  const [orders, setOrders] = useState<PlacedOrder[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const keyRef = useRef<Keypair | null>(null);
  /** recent position reads, to work out what a batch filled */
  const history = useRef<Position[]>([]);
  keyRef.current = tradingKey;

  // Node keys and settlement authority come from the chain, never from the sequencer.
  useEffect(() => {
    if (!config) return;
    readConfig(connection).then(setChain).catch((e) => console.error("config", e));
  }, [config, connection]);

  useEffect(() => {
    setTradingKey(wallet ? loadTradingKey(wallet) : null);
    setPosition(null);
    setOrders([]);
    setCollateral(null);
  }, [wallet]);

  const refreshBalances = useCallback(async () => {
    if (!chain || !publicKey) return;
    const tk = keyRef.current;
    const [usdc, sol, trader, tkSol] = await Promise.all([
      tokenBalance(connection, chain.mint, publicKey),
      connection.getBalance(publicKey),
      tk ? readTrader(connection, tk.publicKey) : Promise.resolve(null),
      tk ? connection.getBalance(tk.publicKey) : Promise.resolve(0),
    ]);
    setWalletUsdc(usdc);
    setWalletSol(sol / 1e9);
    setTradingSol(tkSol / 1e9);
    setCollateral(trader ? trader.collateral : tk ? 0n : null);
    setWithdrawNonce(trader?.withdrawNonce ?? 0n);
  }, [chain, publicKey, connection]);

  /** Ask the 3 nodes for this account's shares (sealed to a fresh reply key) and add them here. */
  const readPosition = useCallback(async (minBatch = -1): Promise<Position | null> => {
    const tk = keyRef.current;
    if (!tk) return null;
    const account = tk.publicKey.toBase58();
    for (let i = 0; i < 8; i++) {
      const { replySecret, requests } = buildAccountRequests(tk.secretKey, account);
      const sealed = await Promise.all(requests.map((r) => api.shares(r.request.node, r)));
      const p = openAccountShares(replySecret, account, sealed);
      const lastBatch = Math.min(...p.lastBatch);
      if (lastBatch >= minBatch || i === 7) {
        const read: Position = { pos: p.pos, cost: p.cost, lastBatch, readAt: Date.now() };
        if (keyRef.current !== tk) return null;
        setPosition(read);
        history.current = [...history.current.filter((h) => h.lastBatch !== lastBatch), read].sort((a, b) => a.lastBatch - b.lastBatch).slice(-50);
        return read;
      }
      await sleep(400);
    }
    return null;
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([refreshBalances(), readPosition().catch((e) => console.warn("position", e))]);
  }, [refreshBalances, readPosition]);

  // Through a ref: `refresh` changes identity when the wallet adapter re-renders, and an
  // effect keyed on it would restart (and re-read everything) on every render.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    void refreshRef.current();
    const t = setInterval(() => void refreshRef.current(), 15_000);
    return () => clearInterval(t);
  }, [tradingKey, wallet, chain]);

  // When a batch with one of our orders settles, attach the result and re-read the position.
  useEffect(
    () =>
      onResult((r) => {
        setOrders((prev) => {
          if (!prev.some((o) => o.receipt.batchId === r.batchId)) return prev;
          // position before this batch = latest read that did not include it yet
          const before = [...history.current].reverse().find((h) => h.lastBatch < r.batchId) ?? null;
          void readPosition(r.batchId)
            .then((after) => {
              if (!after || after.lastBatch < r.batchId) return;
              const filled = before ? (after.pos - before.pos) / SCALE : null;
              setOrders((cur) => cur.map((o) => (o.receipt.batchId === r.batchId ? { ...o, filledLots: filled } : o)));
            })
            .catch(() => undefined);
          return prev.map((o) => (o.receipt.batchId === r.batchId ? { ...o, result: r } : o));
        });
      }),
    [onResult, readPosition],
  );

  // Funding changes everyone's cost: re-read now and then.
  useEffect(() => {
    if (!tradingKey) return;
    const t = setInterval(() => void readPosition().catch(() => undefined), 10_000);
    return () => clearInterval(t);
  }, [tradingKey, readPosition]);

  const run = async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
    setBusy(label);
    try {
      return await fn();
    } finally {
      setBusy(null);
    }
  };

  const createKey = async () => {
    if (!wallet || !signMessage) throw new Error("this wallet cannot sign messages");
    await run("Creating trading key", async () => {
      const kp = await deriveTradingKey(wallet, signMessage);
      keyRef.current = kp;
      setTradingKey(kp);
      await refresh();
    });
  };

  const resetKey = () => {
    if (!wallet) return;
    forgetTradingKey(wallet);
    setTradingKey(null);
    setPosition(null);
    setOrders([]);
  };

  const faucet = () =>
    run("Requesting test funds", async () => {
      if (!wallet) throw new Error("connect a wallet");
      const r = await api.faucet(wallet);
      await refreshBalances();
      return r.signature;
    });

  const deposit = (amount: bigint) =>
    run("Depositing", async () => {
      const tk = keyRef.current;
      if (!publicKey || !tk || !chain || !config) throw new Error("connect a wallet and create a trading key first");
      const tx = await buildPublicDeposit(connection, publicKey, tk, chain.mint, config.mintDecimals, amount);
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      await refreshBalances();
      return sig;
    });

  const withdraw = (amount: bigint) =>
    run("Withdrawing", async () => {
      const tk = keyRef.current;
      if (!publicKey || !tk || !chain) throw new Error("connect a wallet and create a trading key first");
      const trader = await readTrader(connection, tk.publicKey);
      if (!trader) throw new Error("no trading account yet");
      const req = buildWithdrawRequest(tk.secretKey, tk.publicKey.toBase58(), amount, trader.withdrawNonce);
      // A withdrawal waits while this account's orders are still settling (409): retry briefly.
      let w: Awaited<ReturnType<typeof api.withdraw>> | undefined;
      for (let i = 0; !w; i++) {
        try {
          w = await api.withdraw(req);
        } catch (e) {
          if (i >= 8 || (e as { status?: number }).status !== 409 || !/settling|not in sync/.test((e as Error).message)) throw e;
          await sleep(700);
        }
      }
      const sig = await sendWithdrawal(connection, tk, chain.mint, publicKey, amount, trader.withdrawNonce, chain.settlementAuthority, fromB64(w.signature));
      await refresh();
      return sig;
    });

  const placeOrder = async (order: Order): Promise<PlacedOrder> => {
    const tk = keyRef.current;
    if (!tk || !chain) throw new Error("create a trading key first");
    return run("Sending order", async () => {
      for (let attempt = 0; ; attempt++) {
        let b = await api.batch();
        if (b.closesAt - Date.now() < 300) {
          await sleep(Math.max(50, b.closesAt - Date.now() + 80));
          b = await api.batch();
        }
        const signed = buildSignedOrder(tk.secretKey, tk.publicKey.toBase58(), { batchId: b.batchId, ticks: b.ticks.map(BigInt) }, order, chain.nodeBoxKeys);
        try {
          const { receipt, signature } = await api.order(signed);
          const placed: PlacedOrder = {
            receipt,
            receiptSignature: signature,
            receiptVerified: verifyMessage(chain.settlementAuthority.toBytes(), receipt, signature),
            order,
            sealed: signed.sealed,
          };
          setOrders((prev) => [placed, ...prev].slice(0, 20));
          return placed;
        } catch (e) {
          // the batch closed while we were sending: build again for the next one
          if (attempt < 2 && (e as { status?: number }).status === 409 && /not open|closed/.test((e as Error).message)) continue;
          throw e;
        }
      }
    });
  };

  return (
    <Ctx.Provider
      value={{
        chain,
        tradingKey,
        collateral,
        withdrawNonce,
        walletUsdc,
        walletSol,
        tradingSol,
        position,
        orders,
        busy,
        createKey,
        resetKey,
        faucet,
        deposit,
        withdraw,
        placeOrder,
        refresh,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

