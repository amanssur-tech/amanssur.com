// Remote queue client. Cloudflare isolates have no writable disk; queued mail
// lives on the Stellar host, so this module only signs and posts jobs.

import { hmacSHA256 } from "@/lib/mail";
import type { QueueItem } from "@/lib/mail/types";

/** Append a single submission record for digests/CRMs (no local persistence). */
export async function appendSubmission(submission: Record<string, unknown>) {
  console.log("[store] appendSubmission received:", submission);
}

/**
 * Enqueue a mail job on the remote queue.
 *
 * Throws when there is nowhere to put the job or when the queue rejects it.
 * Returning quietly on failure made the queue look like a durable fallback when
 * it was doing nothing, which is how a lost submission could still be reported
 * to the visitor as accepted.
 */
export async function enqueuePending(
  item: QueueItem,
  env: Record<string, string>,
): Promise<void> {
  const remote = env.MAIL_QUEUE_URL;
  if (!remote) {
    throw new Error("enqueuePending: MAIL_QUEUE_URL is not configured");
  }

  const relayToken = env.STELLAR_RELAY_TOKEN;
  const hmacSecret = env.STELLAR_HMAC_SECRET;
  if (!relayToken || !hmacSecret) {
    throw new Error(
      "enqueuePending: STELLAR_RELAY_TOKEN and STELLAR_HMAC_SECRET are required",
    );
  }

  const record = item as Record<string, unknown>;
  const submissionMeta =
    typeof record.submissionId === "string"
      ? { submissionId: record.submissionId, digest: record.digest }
      : {};
  const body = JSON.stringify({
    type: record.type,
    queuedAt: record.queuedAt,
    ...submissionMeta,
    payload: record.payload,
    relay: record.relay,
  });
  const signature = await hmacSHA256(hmacSecret, body);

  let response: Response;
  try {
    response = await fetch(remote, {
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
    throw new Error(`enqueuePending: queue unreachable — ${msg}`, { cause: e });
  }

  if (!response.ok) {
    throw new Error(`enqueuePending: queue rejected the job — HTTP ${response.status}`);
  }

  console.log("[store] queued job (HTTP", response.status, ")");
}
