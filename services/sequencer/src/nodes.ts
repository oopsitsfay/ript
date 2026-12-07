/** Clients for the 3 share nodes. Every control call is signed with the settlement key. */

import { postJson, getJson } from "@ript/runtime";
import {
  signControl,
  type ApplyBody,
  type ControlAction,
  type FundingBody,
  type LiqCheckBody,
  type LiqSharesBody,
  type LiquidateBody,
  type NodeOrder,
  type RiskSharesBody,
  type Sealed,
  type SignedAccountRequest,
  type SignedLiqResult,
  type SignedRiskShare,
  type SumBody,
} from "@ript/shares";

export type NodeId = "a" | "b" | "c";

export class NodeClient {
  constructor(
    readonly id: NodeId,
    readonly url: string,
    private readonly settlementSecret: Uint8Array,
  ) {}

  private control<T, R>(action: ControlAction, body: T, timeoutMs = 5_000): Promise<R> {
    return postJson<R>(`${this.url}/control/${action}`, signControl(this.settlementSecret, this.id, action, body), timeoutMs);
  }

  order(o: NodeOrder): Promise<{ ok: true; orderId: string }> {
    return postJson(`${this.url}/orders`, o, 3_000);
  }

  sum(body: SumBody): Promise<{ D: string[]; S: string[] }> {
    return this.control("sum", body);
  }

  apply(body: ApplyBody): Promise<{ ok: true; applied: boolean; lastBatch: number }> {
    return this.control("apply", body);
  }

  funding(body: FundingBody): Promise<{ ok: true; applied: boolean }> {
    return this.control("funding", body);
  }

  riskShares(body: RiskSharesBody): Promise<SignedRiskShare> {
    return this.control("risk-shares", body);
  }

  /** Nodes b, c: their shares of these accounts, sealed to node a (unreadable here). */
  liqShares(body: LiqSharesBody): Promise<{ node: "b" | "c"; box: Sealed }> {
    return this.control("liq-shares", body);
  }

  /** Node a (fallback checker): one signed yes/no per account. */
  liqCheck(body: LiqCheckBody): Promise<SignedLiqResult> {
    return this.control("liq-check", body, 10_000);
  }

  liquidate(body: LiquidateBody): Promise<{ ok: true; applied: boolean }> {
    return this.control("liquidate", body);
  }

  /** Relay an account request; the answer is sealed to the trader, unreadable here. */
  account(req: SignedAccountRequest): Promise<Sealed> {
    return postJson(`${this.url}/account`, req);
  }

  view(): Promise<unknown> {
    return getJson(`${this.url}/view`);
  }

  health(): Promise<{ ok: boolean; node: string; lastBatch: number }> {
    return getJson(`${this.url}/health`, 2_000);
  }
}

/** Run `fn` against all 3 nodes; retry the whole set (idempotent calls only) with backoff. */
export async function allNodes<R>(nodes: NodeClient[], fn: (n: NodeClient) => Promise<R>, retries = 0): Promise<R[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await Promise.all(nodes.map(fn));
    } catch (e) {
      if (attempt >= retries) throw e;
      await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
    }
  }
}
