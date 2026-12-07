/**
 * Demo market maker. Every batch it quotes from 3 accounts:
 *   M1 bids  MM_SIZE_SOL at −MM_SPREAD_TICKS ticks (0.1% each)
 *   M2 asks  MM_SIZE_SOL at +MM_SPREAD_TICKS ticks
 *   M3 a small far-away bid or ask (alternating), so it is not always the same 2 sides
 * Three orders per batch means every batch reaches the 3-order minimum, so a single
 * user's market order always clears (against the quote, at the spread). Its quotes are
 * encrypted like anyone's: nobody can tell the market maker's orders from users'.
 *
 * Hackathon simplification: one operator runs this liquidity. Its accounts hold large
 * collateral and simply absorb the inventory.
 *
 * Usage: RIPT_CLUSTER=devnet SEQUENCER_URL=http://127.0.0.1:8080 pnpm mm
 */

import { buildSignedOrder, solToLots, type Order } from "@ript/shares";
import { configPda, getReadonlyProgram } from "@ript/vault-client";
import { cluster, getJson, pk, postJson, readDeployment } from "@ript/runtime";
import { conn, ensureFunded, loadBot, SEQ, sleep, type PublicBatch } from "./bots.js";

const SIZE = solToLots(Number(process.env.MM_SIZE_SOL ?? 20));
const SPREAD = Number(process.env.MM_SPREAD_TICKS ?? 3);
const MID = 20;

async function main(): Promise<void> {
  const d = readDeployment();
  if (!d) throw new Error(`no deployment for ${cluster()}: run \`pnpm chain:setup\` first`);
  const cfg = await getReadonlyProgram(conn).account.config.fetch(configPda());
  const boxKeys = cfg.nodeBoxKeys.map((k) => Uint8Array.from(k));
  const bots = ["M1", "M2", "M3"].map(loadBot);
  for (const b of bots) await ensureFunded(b, pk(d.mint), 1_000_000n * 10n ** BigInt(d.mintDecimals));
  console.log(`market maker on ${cluster()}: ${Number(SIZE) / 100} SOL each side at ±${SPREAD / 10}%  (${SEQ})`);

  let last = -1;
  let flip = false;
  let quoted = 0;
  for (;;) {
    try {
      const batch = await getJson<PublicBatch>(`${SEQ}/batch`);
      const left = batch.closesAt - Date.now();
      if (batch.batchId !== last && left > 250) {
        const ticks = batch.ticks.map(BigInt);
        flip = !flip;
        const far = flip ? MID - 8 : MID + 8;
        const orders: Order[] = [
          { side: "buy", size: SIZE, limit: ticks[MID - SPREAD]! },
          { side: "sell", size: SIZE, limit: ticks[MID + SPREAD]! },
          { side: flip ? "buy" : "sell", size: SIZE / 5n || 1n, limit: ticks[far]! },
        ];
        last = batch.batchId;
        const res = await Promise.allSettled(
          bots.map((b, i) => postJson(`${SEQ}/order`, buildSignedOrder(b.kp.secretKey, b.account, { batchId: batch.batchId, ticks }, orders[i]!, boxKeys))),
        );
        const bad = res.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
        if (bad) console.warn(`batch ${batch.batchId}: ${(bad.reason as Error).message}`);
        else if (++quoted % 60 === 0) console.log(`quoted ${quoted} batches (last ${batch.batchId})`);
      }
      await sleep(left > 400 ? Math.min(left - 300, 300) : 150);
    } catch (e) {
      console.warn((e as Error).message);
      await sleep(2000);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
