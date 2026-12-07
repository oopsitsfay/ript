"use client";

import dynamic from "next/dynamic";

// Client-only: wallet, keys and share reconstruction live in the browser.
const App = dynamic(() => import("@/components/App"), {
  ssr: false,
  loading: () => <div className="p-10 text-center text-sm text-[var(--color-mute)]">Loading Ript…</div>,
});

export default function Page() {
  return <App />;
}
