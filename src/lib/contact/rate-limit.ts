// Shared contact rate limits. Counters live on the mail host so rotating
// Worker isolates cannot each grant a fresh submission quota. The client key
// is an HMAC of the visitor IP; the upstream store never receives the raw IP.

import { hmacSHA256 } from "@/lib/mail";

const REQUEST_TIMEOUT_MS = 4_000;
const KEY_PREFIX = "contact-rate-limit:";

export type SharedRateLimitResult = {
  status: "allowed" | "limited" | "unavailable";
  retryAfter?: number;
};

/** Derive the limiter endpoint beside the configured relay or queue script. */
export function resolveRateLimitUrl(env: Record<string, string>): string | null {
  const source = env.STELLAR_RELAY_URL || env.MAIL_QUEUE_URL;
  if (!source) return null;

  try {
    const url = new URL(source);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.search = "";
    url.hash = "";
    const slash = url.pathname.lastIndexOf("/");
    const directory = slash >= 0 ? url.pathname.slice(0, slash + 1) : "/";
    url.pathname = `${directory}rate-limit.php`;
    return url.toString();
  } catch {
    return null;
  }
}

function parseRetryAfter(body: unknown, header: string | null): number | undefined {
  if (typeof body === "object" && body !== null) {
    const value = (body as Record<string, unknown>).retryAfter;
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return Math.ceil(value);
    }
  }
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  }
  return undefined;
}

/**
 * Ask the shared limiter whether this submission may proceed. Transport or
 * upstream failures return unavailable; callers keep Turnstile and the local
 * limits in force so a limiter outage does not drop genuine inquiries.
 */
export async function checkSharedRateLimit(params: {
  ip: string;
  env: Record<string, string>;
}): Promise<SharedRateLimitResult> {
  const url = resolveRateLimitUrl(params.env);
  const token = params.env.STELLAR_RELAY_TOKEN;
  const secret = params.env.STELLAR_HMAC_SECRET;
  if (!url || !token || !secret) return { status: "unavailable" };

  const key = await hmacSHA256(secret, `${KEY_PREFIX}${params.ip}`);
  const body = JSON.stringify({ action: "contact", key });
  const signature = await hmacSHA256(secret, body);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Relay-Token": token,
        "X-Signature": signature,
      },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { status: "unavailable" };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.status === 429) {
    const retryAfter = parseRetryAfter(payload, response.headers.get("retry-after"));
    const result: SharedRateLimitResult = { status: "limited" };
    if (retryAfter !== undefined) result.retryAfter = retryAfter;
    return result;
  }
  if (!response.ok) return { status: "unavailable" };

  if (typeof payload === "object" && payload !== null) {
    const allowed = (payload as Record<string, unknown>).allowed;
    if (allowed === true) return { status: "allowed" };
    if (allowed === false) return { status: "limited" };
  }
  return { status: "unavailable" };
}
