import type { NextConfig } from "next";

// Static export: the app is client-only (wallet, keys and share reconstruction all run in the browser).
const config: NextConfig = {
  output: "export",
  trailingSlash: true, // /trade/ → trade/index.html: works on any static host
  reactStrictMode: true,
  images: { unoptimized: true },
  // @anchor-lang/core's browser build still references Node's fs (unused in the browser)
  turbopack: { resolveAlias: { fs: { browser: "./src/lib/empty.ts" } } },
};

export default config;
