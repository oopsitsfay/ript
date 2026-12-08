import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { THEME_BOOT } from "@/lib/theme";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-grotesk", weight: ["500", "600", "700"], display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jbmono", display: "swap" });

export const metadata: Metadata = {
  title: "Ript: private perps on Solana",
  description: "Private perps on Solana with every layer covered: Helius Rings for deposits, split-order TEE nodes for trades, Arcium MPC for liquidations.",
  icons: { icon: "/icon.svg" },
  openGraph: {
    title: "Ript: private perps on Solana",
    description: "Helius Rings for the money, split-order TEE nodes for the trades, Arcium MPC for liquidations.",
    type: "website",
  },
};

// No theme-color: with it, iOS Safari paints the status-bar strip a flat colour; without it the
// page (and its animated background) shows through behind the clock, edge to edge.
export const viewport: Viewport = { colorScheme: "dark light", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning className={`${inter.variable} ${grotesk.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
