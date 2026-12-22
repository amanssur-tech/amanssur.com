// Minimal decision telemetry for the contact form. Only the sender domain,
// not the full address or message, is included so Cloudflare logs remain
// useful for spam decisions without storing the submission itself.

export type ContactHoneypotState = "missing" | "blank" | "filled" | "unknown";

export type ContactDecision = {
  rayId: string | null;
  senderDomain: string | null;
  honeypot: ContactHoneypotState;
  turnstile: string;
  rateLimit: string;
  outcome: string;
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
