/**
 * Shared environment for setup scripts and (later) services.
 *
 *   RIPT_CLUSTER   localnet | devnet           (default: devnet)
 *   RPC_URL        overrides the cluster's default RPC URL
 *   ADMIN_KEYPAIR  path to the admin / deployer keypair (default: keys/deployer.json)
 *
 * Secrets live in keys/ (gitignored):
 *   keys/deployer.json           admin / deployer / upgrade authority / mint authority
 *   keys/ript_vault-keypair.json program id keypair (AoE2yVwe…)
 *   keys/settlement.json   settlement-authority keypair (held by the sequencer, hackathon simplification)
 *   keys/node-{a,b,c}.json { sign: base64 ed25519 secret (64B), box: base64 X25519 secret (32B) }
 * Public addresses live in deployments/<cluster>.json (committed).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import nacl from "tweetnacl";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

/** Repo root. RIPT_ROOT overrides it (e.g. in Docker); otherwise packages/runtime/{src,dist}/ → ../../.. */
export const ROOT = process.env.RIPT_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const KEYS_DIR = process.env.KEYS_DIR ?? join(ROOT, "keys");
export const DEPLOYMENTS_DIR = join(ROOT, "deployments");
export const DATA_DIR = process.env.DATA_DIR ?? join(ROOT, "data");

export type Cluster = "localnet" | "devnet";

export function cluster(): Cluster {
  const c = (process.env.RIPT_CLUSTER ?? "devnet").toLowerCase();
  if (c !== "localnet" && c !== "devnet") throw new Error(`RIPT_CLUSTER must be localnet or devnet, got ${c}`);
  return c;
}

export function rpcUrl(c: Cluster = cluster()): string {
  if (process.env.RPC_URL) return process.env.RPC_URL;
  return c === "devnet" ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899";
}

export const connection = (): Connection => new Connection(rpcUrl(), "confirmed");

export function explorer(kind: "tx" | "address", id: string, c: Cluster = cluster()): string {
  const q = c === "devnet" ? "?cluster=devnet" : `?cluster=custom&customUrl=${encodeURIComponent(rpcUrl(c))}`;
  return `https://explorer.solana.com/${kind}/${id}${q}`;
}

/* --------------------------------- keys --------------------------------- */

export function readKeypair(path: string): Keypair {
  const bytes = JSON.parse(readFileSync(path, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

function writeSecret(path: string, contents: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, { mode: 0o600 });
}

/** Admin = deployer = program upgrade authority = mock USDC mint authority. */
export function adminKeypair(): Keypair {
  const path = process.env.ADMIN_KEYPAIR ?? join(KEYS_DIR, "deployer.json");
  if (!existsSync(path)) throw new Error(`admin keypair not found at ${path} (set ADMIN_KEYPAIR)`);
  return readKeypair(path);
}

/** Loads keys/settlement.json, creating it on first run. */
export function settlementKeypair(create = false): Keypair {
  const path = join(KEYS_DIR, "settlement.json");
  if (!existsSync(path)) {
    if (!create) throw new Error(`missing ${path}: run \`pnpm chain:setup\` first`);
    const kp = Keypair.generate();
    writeSecret(path, JSON.stringify(Array.from(kp.secretKey)));
    return kp;
  }
  return readKeypair(path);
}

export const NODE_IDS = ["a", "b", "c"] as const;
export type NodeId = (typeof NODE_IDS)[number];

export interface NodeKeys {
  id: NodeId;
  sign: nacl.SignKeyPair;
  box: nacl.BoxKeyPair;
}

/** Loads keys/node-<id>.json, creating it on first run. */
export function nodeKeys(id: NodeId, create = false): NodeKeys {
  const path = join(KEYS_DIR, `node-${id}.json`);
  if (!existsSync(path)) {
    if (!create) throw new Error(`missing ${path}: run \`pnpm chain:setup\` first`);
    const sign = nacl.sign.keyPair();
    const box = nacl.box.keyPair();
    writeSecret(path, JSON.stringify({
      sign: Buffer.from(sign.secretKey).toString("base64"),
      box: Buffer.from(box.secretKey).toString("base64"),
    }));
    return { id, sign, box };
  }
  const raw = JSON.parse(readFileSync(path, "utf8")) as { sign: string; box: string };
  return {
    id,
    sign: nacl.sign.keyPair.fromSecretKey(Uint8Array.from(Buffer.from(raw.sign, "base64"))),
    box: nacl.box.keyPair.fromSecretKey(Uint8Array.from(Buffer.from(raw.box, "base64"))),
  };
}

/* ------------------------------ deployments ------------------------------ */

export interface Deployment {
  cluster: Cluster;
  programId: string;
  mint: string;
  mintDecimals: number;
  config: string;
  vault: string;
  admin: string;
  settlementAuthority: string;
  nodes: { id: NodeId; signPubkey: string; boxPubkey: string }[];
  updatedAt: string;
}

export const deploymentPath = (c: Cluster = cluster()): string => join(DEPLOYMENTS_DIR, `${c}.json`);

export function readDeployment(c: Cluster = cluster()): Deployment | null {
  const p = deploymentPath(c);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Deployment) : null;
}

export function writeDeployment(d: Deployment): void {
  mkdirSync(DEPLOYMENTS_DIR, { recursive: true });
  writeFileSync(deploymentPath(d.cluster), JSON.stringify(d, null, 2) + "\n");
}

export const pk = (s: string): PublicKey => new PublicKey(s);
