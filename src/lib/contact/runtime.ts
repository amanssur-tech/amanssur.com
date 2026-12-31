// Shared contact runtime bindings and Durable Object contracts.
import type { SubmissionDigest } from "@/lib/mail/types";

// Extract string-valued environment entries while leaving bindings like
// Durable Objects out of code paths that expect simple configuration records.
export function readStringEnv(source: unknown): Record<string, string> {
  if (typeof source !== "object" || source === null) return {};
  const record = source as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") result[key] = value;
  }
  return result;
}

export type ContactStateAcceptance = {
  submissionId: string;
  key: string;
  fingerprint: string;
  digest: SubmissionDigest;
  /** Binds the acceptance to the in-progress reservation held by this request. */
  leaseToken?: string;
};

export type ContactStateOutboxJob = {
  kind: "notification" | "autoreply";
  relay: Record<string, unknown>;
};

export type ContactStateOutboxInput = {
  acceptance: ContactStateAcceptance;
  jobs: ContactStateOutboxJob[];
};

export type ContactStateOutboxResult = {
  accepted: boolean;
  existing: boolean;
  jobCount: number;
};

export type ContactStateDeliveryStatus = {
  notificationPending: boolean;
  autoReplyPending: boolean;
};

export type ContactStateJobInput = {
  kind: "notification" | "autoreply";
  relay: Record<string, unknown>;
  submissionId?: string;
  acceptance?: ContactStateAcceptance;
};

export type ContactStateAttemptResult =
  | { allowed: true }
  | { allowed: false; retryAfter: number }
  | { allowed: false; disposable: true };

export type ContactStateDisposableRefreshResult = {
  ok: boolean;
  count: number;
  updatedAt: number | null;
  nextRefreshAt: number;
  error?: string;
};

export type ContactStateReserveResult =
  | { status: "allowed"; leaseToken?: string }
  | { status: "accepted" }
  | { status: "in_progress"; retryAfter: number }
  | { status: "duplicate"; retryAfter: number }
  | { status: "limited"; retryAfter: number };

export type ContactStateRpc = {
  admitAttempt(
    key: string,
    disposableDomain?: string,
  ): Promise<ContactStateAttemptResult>;
  refreshDisposableDomains(): Promise<ContactStateDisposableRefreshResult>;
  reserveSubmission(
    key: string,
    fingerprint: string,
    submissionId?: string,
  ): Promise<ContactStateReserveResult>;
  releaseSubmission(submissionId: string, leaseToken?: string): Promise<void>;
  acceptSubmission(
    input: ContactStateAcceptance,
  ): Promise<{ accepted: boolean }>;
  acceptSubmissionWithJobs(
    input: ContactStateOutboxInput,
  ): Promise<ContactStateOutboxResult>;
  deliverOutboxNow(submissionId: string): Promise<ContactStateDeliveryStatus>;
  enqueueJob(input: ContactStateJobInput): Promise<{ queued: boolean }>;
};

type ContactStateNamespaceLike = {
  idFromName(name: string): unknown;
  get(id: unknown): ContactStateRpc;
};

/** Resolve the singleton contact state object without leaking binding shapes. */
export function getContactState(source: unknown): ContactStateRpc | null {
  if (typeof source !== "object" || source === null) return null;
  const namespace = (source as { CONTACT_STATE?: unknown }).CONTACT_STATE;
  if (
    typeof namespace !== "object" ||
    namespace === null ||
    typeof (namespace as ContactStateNamespaceLike).idFromName !== "function" ||
    typeof (namespace as ContactStateNamespaceLike).get !== "function"
  ) {
    return null;
  }
  const binding = namespace as ContactStateNamespaceLike;
  return binding.get(binding.idFromName("global"));
}
