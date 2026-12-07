# Decisions

Choices made where the build prompt was unclear, and fixes to it. Newest last.

1. **Name: Ript** (identifiers `ript`, program `ript_vault`), replacing the working name UNSEEN. The repo root is the project root, so there's no nested `ript/` folder.
2. **pnpm workspaces, ESM, vitest.** TypeScript compiled with `tsc`; `@ript/shares` is consumed by the services and the app.
3. **PnL needs an extra scale factor.** The prompt writes `PnL = pos × mark − cost`, but `cost` carries an extra `COST_SCALE` (10^6). The implemented formula is `pnl = pos × mark × COST_SCALE − cost`. All value quantities share one "raw" unit, converted to micro-USD only in the browser by dividing by `RAW_PER_MICRO_USD = SCALE × COST_SCALE × 100`.
4. **Dust is public.** Total buy fill is `D[i*] × rB` and total sell fill is `S[i*] × rS`, both public, so `dust = buyTotal − sellTotal` is known exactly. The backstop account takes a position of `−dust` each batch, so all positions net to zero.
5. **Tie-break.** If several ticks give the same maximum V, the tick closest to the middle wins. At equal distance, the lower tick wins, so the result is deterministic.
6. **Funding sign.** `cost += pos × f_ppm × mark`: when batches clear above oracle (f > 0), longs pay and shorts receive. `f_ppm = f × 10^6`, which equals `COST_SCALE`, so no division is needed.
7. **Min 3 orders vs the 2-trader demo.** The prompt requires ≥3 orders before revealing depth, but the demo crosses only 2 traders. Demo bots will submit a third, non-crossing order each batch so the rule stays on. `clearBatch` takes `minOrders` as a parameter only for tests.
8. **Negative aggregate depth is rejected.** If summed depth at any tick decodes negative, the batch is malformed and is rejected. A server can't tell which order caused it without breaking privacy; ZK range proofs are the fix.
9. **Pitch wording: "every second", not "every slot".** The batch clock defaults to 1s, so "every slot" would be a false claim. Change the wording if the batch interval is later tied to slots.
10. **Integrity gap, added to the README.** Additive shares give privacy if 1 of 3 nodes is honest, but no integrity: one bad node can corrupt results. Roadmap: MAC'd shares (SPDZ-style) or clearing inside Arcium, which already provides authenticated MPC.
11. **Open question for phase 6 (Arcium).** The circuit gets 3 shares mod 2^127 − 1. Their plain sum is below 3p < 2^129, which overflows u128, so the circuit must reduce pairwise or use a wider integer type, then decode sign (values > p/2 are negative). Check the Arcis types before writing the circuit.
