// Minimal decision telemetry for the contact form. Only the sender domain,
// not the full address or message, is included so Cloudflare logs remain
// useful for spam decisions without storing the submission itself.

export type ContactHoneypotState = "missing" | "blank" | "filled" | "unknown";

export type ContactDecisionCategory =
  | "accepted"
  | "request"
  | "validation"
  | "abuse"
  | "rate_limit"
  | "delivery"
  | "internal";

const OUTCOME_CATEGORIES: Record<string, ContactDecisionCategory> = {
  accepted: "accepted",
  accepted_queued: "accepted",
  accepted_duplicate: "accepted",
  unsupported_media_type: "request",
  forbidden_origin: "request",
  invalid_body: "request",
  payload_too_large: "request",
  invalid: "validation",
  blocked: "abuse",
  turnstile_failed: "abuse",
  rate_limited: "rate_limit",
  mail_failed: "delivery",
  accept_failed: "delivery",
  error: "internal",
};

export function contactDecisionCategory(
  outcome: string,
): ContactDecisionCategory {
  return OUTCOME_CATEGORIES[outcome] ?? "internal";
}

export type ContactDecision = {
  rayId: string | null;
  senderDomain: string | null;
  honeypot: ContactHoneypotState;
  turnstile: string;
  rateLimit: string;
  outcome: string;
  category: ContactDecisionCategory;
  status: number;
};

export function senderDomainFrom(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const at = value.lastIndexOf("@");
  if (at < 0) return null;
  const domain = value
    .slice(at + 1)
    .trim()
    .toLowerCase();
  if (!domain || domain.length > 253) return null;
  return /^[a-z0-9.-]+$/.test(domain) ? domain : null;
}

export function logContactDecision(decision: ContactDecision): void {
  console.info(
    `[contact-decision] ${JSON.stringify({ event: "contact_decision", ...decision })}`,
  );
}
