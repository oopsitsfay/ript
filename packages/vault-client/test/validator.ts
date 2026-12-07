/**
 * Starts a fresh solana-test-validator with ript_vault preloaded at its program id,
 * waits until it is healthy, and stops it after the tests.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection } from "@solana/web3.js";
import { IDL } from "../src/idl/idl.js";

export const RPC_PORT = 8899;
export const RPC_URL = `http://127.0.0.1:${RPC_PORT}`;

let validator: ChildProcess | undefined;
let ledger: string | undefined;

export async function setup(): Promise<void> {
  const so = resolve(dirname(fileURLToPath(import.meta.url)), "../../../target/deploy/ript_vault.so");
  if (!existsSync(so)) throw new Error(`missing ${so}: run \`anchor build\` first`);
  ledger = mkdtempSync(join(tmpdir(), "ript-ledger-"));
  validator = spawn(
    "solana-test-validator",
    ["--reset", "--quiet", "--ledger", ledger, "--rpc-port", String(RPC_PORT), "--bpf-program", IDL.address, so],
    { stdio: "ignore" },
  );
  const conn = new Connection(RPC_URL, "confirmed");
  for (let i = 0; i < 120; i++) {
    try {
      await conn.getLatestBlockhash();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("solana-test-validator did not become healthy in 60s");
}

export async function teardown(): Promise<void> {
  validator?.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  if (ledger) rmSync(ledger, { recursive: true, force: true });
}
