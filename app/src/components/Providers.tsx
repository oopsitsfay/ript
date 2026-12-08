"use client";

import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { rpcUrlFor } from "@/lib/api";
import { MarketProvider, useMarket } from "./MarketProvider";
import { TraderProvider } from "./TraderProvider";

/** Module-level: an inline object would make ConnectionProvider build a new Connection on every render. */
const CONNECTION_CONFIG = { commitment: "confirmed" } as const;

/** Wallets come from the Wallet Standard (Phantom, Solflare, Backpack… are detected automatically). */
function WalletLayer({ children }: { children: ReactNode }) {
  const { config } = useMarket();
  const endpoint = useMemo(() => rpcUrlFor(config?.cluster ?? "devnet"), [config?.cluster]);
  return (
    <ConnectionProvider endpoint={endpoint} config={CONNECTION_CONFIG}>
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>
          <TraderProvider>{children}</TraderProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MarketProvider>
      <WalletLayer>{children}</WalletLayer>
    </MarketProvider>
  );
}
