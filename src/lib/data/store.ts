// src/lib/data/store.ts
// Cloudflare-safe version: no filesystem access, just remote queue or logging.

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

  let response: Response;
  try {
    response = await fetch(remote, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: (item as Record<string, unknown>).type as string,
        payload: (item as Record<string, unknown>).payload,
      }),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`enqueuePending: queue unreachable — ${msg}`);
  }

  if (!response.ok) {
    throw new Error(`enqueuePending: queue rejected the job — HTTP ${response.status}`);
  }

  console.log("[store] queued job (HTTP", response.status, ")");
}
