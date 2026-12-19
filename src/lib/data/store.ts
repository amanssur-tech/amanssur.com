// Queue client backed by the contact Durable Object. A queued job and its
// submission record are written by the same object transaction.
import type { QueueItem } from "@/lib/mail/types";
import type {
  ContactStateAcceptance,
  ContactStateRpc,
} from "@/lib/contact/state-types";

function isRelayRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Enqueue one mail job. When a notification falls back to the queue, the
 * submission acceptance is committed in the same Durable Object transaction.
 */
export async function enqueuePending(
  item: QueueItem,
  state: ContactStateRpc,
  acceptance?: ContactStateAcceptance,
): Promise<void> {
  const record = item as unknown as Record<string, unknown>;
  const kind =
    record.type === "notification"
      ? "notification"
      : record.type === "autoresponder"
        ? "autoreply"
        : null;
  if (!kind) {
    throw new Error("enqueuePending: invalid job type");
  }
  if (!isRelayRecord(record.relay)) {
    throw new Error("enqueuePending: missing relay payload");
  }

  const submissionId =
    typeof record.submissionId === "string"
      ? record.submissionId
      : undefined;
  const result = await state.enqueueJob({
    kind,
    relay: record.relay,
    ...(submissionId ? { submissionId } : {}),
    ...(acceptance ? { acceptance } : {}),
  });
  if (!result.queued) {
    throw new Error("enqueuePending: queue rejected the job");
  }
}
