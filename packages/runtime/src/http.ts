/** Minimal JSON-over-HTTP client with a timeout. Throws HttpError on non-2xx. */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    url: string,
  ) {
    super(`${status} from ${url}: ${typeof body === "string" ? body : JSON.stringify(body)}`);
  }
}

export async function postJson<T>(url: string, body: unknown, timeoutMs = 5_000): Promise<T> {
  return requestJson<T>(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }, timeoutMs);
}

export async function getJson<T>(url: string, timeoutMs = 5_000): Promise<T> {
  return requestJson<T>(url, { method: "GET" }, timeoutMs);
}

async function requestJson<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  if (!res.ok) throw new HttpError(res.status, parsed, url);
  return parsed as T;
}
