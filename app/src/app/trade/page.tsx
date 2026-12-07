"use client";

import dynamic from "next/dynamic";
import { Logo } from "@/components/Logo";

// Client-only: wallet, keys and share reconstruction live in the browser.
const App = dynamic(() => import("@/components/App"), {
  ssr: false,
  loading: () => (
    <div className="grid min-h-screen place-items-center">
      <div className="flex flex-col items-center gap-3 text-sm text-[var(--color-mute)]">
        <span className="pulse">
          <Logo size={28} withText={false} />
        </span>
        Loading the terminal…
      </div>
    </div>
  ),
});

export default function TradePage() {
  return <App />;
}
