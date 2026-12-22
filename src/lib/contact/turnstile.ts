// Turnstile verification for the public contact form. The token is redeemed
// once at Siteverify; the expected action and frontend hostnames are checked
// here so a token minted for another site or purpose cannot pass.

export const TURNSTILE_ACTION = "contact";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SITEVERIFY_TIMEOUT_MS = 8_000;
const MAX_TOKEN_LENGTH = 2048;

const PRODUCTION_HOSTNAMES = ["amanssur.com", "www.amanssur.com"] as const;
const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1"] as const;

export type TurnstileFailure =
  | "missing_token"
  | "invalid_token"
  | "not_configured"
  | "network_error"
  | "upstream_error"
  | "verification_failed"
  | "action_mismatch"
  | "hostname_mismatch";

export type TurnstileVerification =
  { ok: true } | { ok: false; reason: TurnstileFailure };

/** Hostnames the backend accepts from Siteverify for this surface. */
export function expectedTurnstileHostnames(
  env: Record<string, string>,
  isProd: boolean,
): Set<string> {
  const configured = (env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);
  const hostnames = new Set(
    configured.length > 0 ? configured : PRODUCTION_HOSTNAMES,
  );

  if (!isProd) {
    for (const hostname of LOCAL_HOSTNAMES) hostnames.add(hostname);
  } else {
    for (const hostname of LOCAL_HOSTNAMES) hostnames.delete(hostname);
  }

  return hostnames;
}

/**
 * Verify a Turnstile token server-side. Network, upstream and configuration
 * failures fail closed so a broken check cannot silently reopen the form.
 */
export async function verifyTurnstile(params: {
  token: string;
  remoteIp: string;
  env: Record<string, string>;
  isProd: boolean;
}): Promise<TurnstileVerification> {
  const token = params.token.trim();
  if (!token) return { ok: false, reason: "missing_token" };
  if (token.length > MAX_TOKEN_LENGTH)
    return { ok: false, reason: "invalid_token" };

  const secret = (params.env.TURNSTILE_SECRET ?? "").trim();
  if (!secret) return { ok: false, reason: "not_configured" };

  const expectedHostnames = expectedTurnstileHostnames(
    params.env,
    params.isProd,
  );
  if (expectedHostnames.size === 0) {
    return { ok: false, reason: "not_configured" };
  }

  const body = new URLSearchParams({
    secret,
    response: token,
  });
  if (params.remoteIp && params.remoteIp !== "unknown") {
    body.set("remoteip", params.remoteIp);
  }

  let response: Response;
  try {
    response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: "network_error" };
  }

  if (!response.ok) return { ok: false, reason: "upstream_error" };

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    return { ok: false, reason: "upstream_error" };
  }
  if (typeof result !== "object" || result === null) {
    return { ok: false, reason: "upstream_error" };
  }

  const record = result as Record<string, unknown>;
  if (record.success !== true) {
    return { ok: false, reason: "verification_failed" };
  }
  if (record.action !== TURNSTILE_ACTION) {
    return { ok: false, reason: "action_mismatch" };
  }
  if (
    typeof record.hostname !== "string" ||
    !expectedHostnames.has(record.hostname.toLowerCase())
  ) {
    return { ok: false, reason: "hostname_mismatch" };
  }

  return { ok: true };
}
