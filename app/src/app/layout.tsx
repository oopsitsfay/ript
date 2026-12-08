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
  description: "SOL-PERP where no server sees your side, size, PnL or liquidation price. You can't hunt what you can't see.",
  icons: { icon: "/icon.svg" },
  openGraph: {
    title: "Ript: private perps on Solana",
    description: "You can't hunt what you can't see. Orders split into 3 random shares, one fair price per second.",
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
