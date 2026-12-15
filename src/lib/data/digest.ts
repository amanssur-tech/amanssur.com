// Sends one compact submission summary to the Stellar weekly digest store.
// Recording is best-effort: a digest outage must never make the contact form fail.

import { hmacSHA256 } from "@/lib/mail";

export interface DigestSubmission {
  firstName: string;
  lastName: string;
  email: string;
  reason: string;
  subject: string;
  message: string;
  lang: string;
}

export async function recordSubmissionDigest(
  submission: DigestSubmission,
  env: Record<string, string>,
): Promise<void> {
  const relayUrl = env.STELLAR_RELAY_URL;
  const relayToken = env.STELLAR_RELAY_TOKEN;
  const hmacSecret = env.STELLAR_HMAC_SECRET;

  if (!relayUrl) {
    throw new Error("recordSubmissionDigest: STELLAR_RELAY_URL is not configured");
  }
  if (!relayToken || !hmacSecret) {
    throw new Error(
      "recordSubmissionDigest: STELLAR_RELAY_TOKEN and STELLAR_HMAC_SECRET are required",
    );
  }

  const body = JSON.stringify({
    ts: new Date().toISOString(),
    firstName: submission.firstName,
    lastName: submission.lastName,
    email: submission.email,
    reason: submission.reason,
    subject: submission.subject,
    message: submission.message.slice(0, 1000),
    lang: submission.lang,
  });
  const signature = await hmacSHA256(hmacSecret, body);
  const endpoint = new URL("digest.php", relayUrl).toString();

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Relay-Token": relayToken,
        "X-Signature": signature,
      },
      body,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`recordSubmissionDigest: digest store unreachable — ${msg}`, { cause: e });
  }

  if (!response.ok) {
    throw new Error(
      `recordSubmissionDigest: digest store rejected the record — HTTP ${response.status}`,
    );
  }
}
