// Shared contracts between the contact route, mail flow and Durable Object.
import type { SubmissionDigest } from "@/lib/mail/types";

export type ContactStateAcceptance = {
  submissionId: string;
  key: string;
  fingerprint: string;
  digest: SubmissionDigest;
};

export type ContactStateJobInput = {
  kind: "notification" | "autoreply";
  relay: Record<string, unknown>;
  submissionId?: string;
  acceptance?: ContactStateAcceptance;
};

export type ContactStateAttemptResult =
  { allowed: true } | { allowed: false; retryAfter: number };

export type ContactStateReserveResult =
  | { status: "allowed" }
  | { status: "accepted" }
  | { status: "duplicate"; retryAfter: number }
  | { status: "limited"; retryAfter: number };

export type ContactStateRpc = {
  admitAttempt(key: string): Promise<ContactStateAttemptResult>;
  reserveSubmission(
    key: string,
    fingerprint: string,
    submissionId?: string,
  ): Promise<ContactStateReserveResult>;
  acceptSubmission(
    input: ContactStateAcceptance,
  ): Promise<{ accepted: boolean }>;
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
