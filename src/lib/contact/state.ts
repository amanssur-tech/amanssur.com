// Shared contact state lives in one SQLite-backed Durable Object. It owns
// rate limits, duplicate fingerprints, accepted submissions, retry jobs,
// queue-health alerts, the weekly digest and the disposable-domain snapshot;
// the mail relay only sends messages.
import { DurableObject } from "cloudflare:workers";
import { sendStoredRelayBody } from "@/lib/mail";
import { sendSlackMessage, postSlackWebhook } from "@/lib/slack";
import { DisposableSnapshotStore } from "@/lib/antispam/snapshot";
import type { SubmissionDigest } from "@/lib/mail/types";
import { buildWeeklyDigestBatch, nextWeeklyDigestAt } from "./digest";
import {
  readStringEnv,
  type ContactStateAcceptance,
  type ContactStateAttemptResult,
  type ContactStateDisposableRefreshResult,
  type ContactStateJobInput,
  type ContactStateOutboxInput,
  type ContactStateOutboxJob,
  type ContactStateOutboxResult,
  type ContactStateDeliveryStatus,
  type ContactStateReserveResult,
} from "./runtime";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ATTEMPT_WINDOW_MS = MINUTE;
const ATTEMPT_LIMIT = 5;

const DUP_WINDOW_MS = 10 * MINUTE;
const SUBMISSION_RETENTION_MS = 90 * DAY;
const MAX_PENDING_SUBMISSION_AGE_MS = 180 * DAY;

const MAX_JOB_ATTEMPTS = 30;
const RETRY_BASE_MS = MINUTE;
const RETRY_MAX_MS = DAY;
const JOB_LEASE_MS = 65 * SECOND;
// A reservation only needs to outlive one normal request (bounded by the relay
// and upstream request timeouts). Keeping it short also lets a crashed request
// stop blocking the visitor eventually; retried relay calls carry the same
// Idempotency-Key so the relay can deduplicate a late replay.
const RESERVATION_LEASE_MS = 2 * MINUTE;

const HEALTH_THRESHOLD = 10;
const HEALTH_INTERVAL_MS = HOUR;
const DIGEST_RETRY_MS = HOUR;
const DIGEST_BATCH_INTERVAL_MS = SECOND;
const CLEANUP_INTERVAL_MS = HOUR;

type LimitWindow = { windowMs: number; max: number };
type LimitPolicy = { cooldownMs: number; windows: LimitWindow[] };

const ACCEPTED_LIMITS: LimitPolicy = {
  cooldownMs: 5 * SECOND,
  windows: [
    { windowMs: 5 * MINUTE, max: 3 },
    { windowMs: HOUR, max: 5 },
    { windowMs: DAY, max: 10 },
  ],
};

const RATE_KEY_LIMITS: LimitPolicy = {
  cooldownMs: 5 * SECOND,
  windows: [
    { windowMs: 5 * MINUTE, max: 3 },
    { windowMs: HOUR, max: 5 },
    { windowMs: DAY, max: 10 },
  ],
};

const RATE_GLOBAL_LIMITS: LimitPolicy = {
  cooldownMs: 0,
  windows: [
    { windowMs: 5 * MINUTE, max: 15 },
    { windowMs: HOUR, max: 30 },
    { windowMs: DAY, max: 80 },
  ],
};

type StoredSubmission = {
  id: string;
  acceptedAt: number;
  digest: SubmissionDigest | null;
  digestPostedAt: number | null;
};

type StoredJob = {
  id: string;
  kind: "notification" | "autoreply";
  relay: Record<string, unknown>;
  submissionId?: string;
  attempts: number;
  state: "pending" | "sending";
  nextAttemptAt: number;
  createdAt: number;
  leaseToken?: string;
  leaseUntil?: number;
  lastError?: string;
  lastFailedAt?: number;
};

type StoredReservation = {
  id: string;
  leaseToken: string;
  leaseUntil: number;
  createdAt: number;
};

function finiteTimes(value: unknown, now: number, windowMs: number): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is number =>
        typeof item === "number" &&
        Number.isFinite(item) &&
        now - item < windowMs,
    )
    .sort((a, b) => a - b)
    .slice(-500);
}

function checkLimits(
  times: number[],
  now: number,
  policy: LimitPolicy,
): { allowed: boolean; retryAfter: number } {
  let retryAfter = 0;
  const newest = times[times.length - 1];
  if (policy.cooldownMs > 0 && newest !== undefined) {
    const remaining = newest + policy.cooldownMs - now;
    if (remaining > 0) {
      retryAfter = Math.max(retryAfter, Math.ceil(remaining / SECOND));
    }
  }
  for (const limit of policy.windows) {
    const recent = times.filter((time) => now - time < limit.windowMs);
    if (recent.length < limit.max) continue;
    const oldestBlocking = recent[recent.length - limit.max] ?? now;
    const release = oldestBlocking + limit.windowMs - now;
    retryAfter = Math.max(retryAfter, Math.ceil(Math.max(1, release) / SECOND));
  }
  return { allowed: retryAfter === 0, retryAfter: Math.max(1, retryAfter) };
}

function retryDelayMs(attempts: number): number {
  const exponent = Math.min(8, Math.max(0, attempts));
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** exponent);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export class ContactState extends DurableObject<Env> {
  private disposableSnapshotStore: DisposableSnapshotStore | null = null;

  private kv() {
    return this.ctx.storage.kv;
  }

  private mutate<T>(callback: () => T): T {
    return this.ctx.storage.transactionSync(callback);
  }

  private get disposableSnapshot(): DisposableSnapshotStore {
    if (!this.disposableSnapshotStore) {
      this.disposableSnapshotStore = new DisposableSnapshotStore({
        get: (key) => this.kv().get<unknown>(key),
        put: (key, value) => {
          this.kv().put(key, value);
        },
        delete: (key) => {
          this.kv().delete(key);
        },
        transaction: (callback) => this.mutate(callback),
      });
    }
    return this.disposableSnapshotStore;
  }

  private async ensureDisposableSnapshot(
    now: number,
  ): Promise<Set<string> | null> {
    return this.disposableSnapshot.ensure(now);
  }

  async refreshDisposableDomains(): Promise<ContactStateDisposableRefreshResult> {
    const now = Date.now();
    const result = await this.disposableSnapshot.refresh(now);
    await this.ensureAlarm(now);
    return result;
  }

  async admitAttempt(
    key: string,
    disposableDomain?: string,
  ): Promise<ContactStateAttemptResult> {
    const now = Date.now();
    const checkDisposable =
      typeof disposableDomain === "string" && disposableDomain.trim() !== "";
    const disposableBlocked = checkDisposable
      ? await this.disposableSnapshot.matches(
          disposableDomain,
          readStringEnv(this.env).DISPOSABLE_EXTRA,
          now,
        )
      : false;
    const result = this.mutate((): ContactStateAttemptResult => {
      const storageKey = `attempt:${key}`;
      const attempts = finiteTimes(
        this.kv().get<number[]>(storageKey),
        now,
        ATTEMPT_WINDOW_MS,
      );
      if (attempts.length >= ATTEMPT_LIMIT) {
        const oldestBlocking = attempts[attempts.length - ATTEMPT_LIMIT] ?? now;
        const retryAfter = Math.max(
          1,
          Math.ceil((oldestBlocking + ATTEMPT_WINDOW_MS - now) / SECOND),
        );
        return { allowed: false, retryAfter };
      }
      attempts.push(now);
      this.kv().put(storageKey, attempts);
      if (disposableBlocked) return { allowed: false, disposable: true };
      return { allowed: true };
    });
    if (checkDisposable) await this.ensureAlarm(now);
    return result;
  }

  private submissionKey(id: string): string {
    return `submission:${id}`;
  }

  private reservationKey(id: string): string {
    return `reservation:${id}`;
  }

  private clearReservation(id: string, leaseToken?: string): void {
    const key = this.reservationKey(id);
    const current = this.kv().get<StoredReservation>(key);
    if (!current) return;
    // A stale request must not clear a lease another request has since claimed.
    if (leaseToken && current.leaseToken !== leaseToken) return;
    this.kv().delete(key);
  }

  private jobKey(id: string): string {
    return `job:${id}`;
  }

  private duplicateRetryAfter(fingerprint: string, now: number): number | null {
    const seen = this.kv().get<number>(`dup:${fingerprint}`);
    if (typeof seen !== "number") return null;
    const remaining = seen + DUP_WINDOW_MS - now;
    if (remaining > 0) return Math.max(1, Math.ceil(remaining / SECOND));
    this.kv().delete(`dup:${fingerprint}`);
    return null;
  }

  private acceptNewLocked(input: ContactStateAcceptance, now: number): boolean {
    const acceptedKey = `accepted:${input.key}`;
    const accepted = finiteTimes(
      this.kv().get<number[]>(acceptedKey),
      now,
      DAY,
    );
    const quota = checkLimits(accepted, now, ACCEPTED_LIMITS);
    if (!quota.allowed) return false;
    if (this.duplicateRetryAfter(input.fingerprint, now) !== null) return false;

    accepted.push(now);
    this.kv().put(acceptedKey, accepted);
    this.kv().put(`dup:${input.fingerprint}`, now);
    const record: StoredSubmission = {
      id: input.submissionId,
      acceptedAt: now,
      digest: input.digest,
      digestPostedAt: null,
    };
    this.kv().put(this.submissionKey(input.submissionId), record);
    if (typeof this.kv().get<number>("meta:nextDigestAt") !== "number") {
      this.kv().put("meta:nextDigestAt", nextWeeklyDigestAt(now));
    }
    return true;
  }

  private acceptLocked(input: ContactStateAcceptance, now: number): boolean {
    const existing = this.kv().get<StoredSubmission>(
      this.submissionKey(input.submissionId),
    );
    if (existing) {
      this.clearReservation(input.submissionId, input.leaseToken);
      return true;
    }
    if (!this.acceptNewLocked(input, now)) return false;
    this.clearReservation(input.submissionId, input.leaseToken);
    return true;
  }

  private storePendingJobLocked(
    job: ContactStateOutboxJob,
    submissionId: string | undefined,
    now: number,
  ): string {
    const id = crypto.randomUUID();
    const stored: StoredJob = {
      id,
      kind: job.kind,
      relay: job.relay,
      ...(submissionId ? { submissionId } : {}),
      attempts: 0,
      state: "pending",
      nextAttemptAt: now,
      createdAt: now,
    };
    this.kv().put(this.jobKey(id), stored);
    return id;
  }

  async reserveSubmission(
    key: string,
    fingerprint: string,
    submissionId?: string,
  ): Promise<ContactStateReserveResult> {
    const now = Date.now();
    const result = this.mutate((): ContactStateReserveResult => {
      // A browser retry carrying the same submission id is idempotent even
      // after the duplicate fingerprint window has elapsed.
      if (
        submissionId &&
        this.kv().get<StoredSubmission>(this.submissionKey(submissionId))
      ) {
        return { status: "accepted" };
      }
      if (submissionId) {
        const reservation = this.kv().get<StoredReservation>(
          this.reservationKey(submissionId),
        );
        if (reservation) {
          if (reservation.leaseUntil > now) {
            return {
              status: "in_progress",
              retryAfter: Math.max(
                1,
                Math.ceil((reservation.leaseUntil - now) / SECOND),
              ),
            };
          }
          this.kv().delete(this.reservationKey(submissionId));
        }
      }
      const accepted = finiteTimes(
        this.kv().get<number[]>(`accepted:${key}`),
        now,
        DAY,
      );
      const quota = checkLimits(accepted, now, ACCEPTED_LIMITS);
      if (!quota.allowed) {
        return { status: "limited", retryAfter: quota.retryAfter };
      }
      const duplicateRetryAfter = this.duplicateRetryAfter(fingerprint, now);
      if (duplicateRetryAfter !== null) {
        return { status: "duplicate", retryAfter: duplicateRetryAfter };
      }

      const keyKey = `rate:${key}`;
      const rateKey = finiteTimes(this.kv().get<number[]>(keyKey), now, DAY);
      const globalKey = "rate:global";
      const rateGlobal = finiteTimes(
        this.kv().get<number[]>(globalKey),
        now,
        DAY,
      );
      const keyLimit = checkLimits(rateKey, now, RATE_KEY_LIMITS);
      const globalLimit = checkLimits(rateGlobal, now, RATE_GLOBAL_LIMITS);
      if (!keyLimit.allowed || !globalLimit.allowed) {
        return {
          status: "limited",
          retryAfter: Math.max(keyLimit.retryAfter, globalLimit.retryAfter),
        };
      }

      rateKey.push(now);
      rateGlobal.push(now);
      this.kv().put(keyKey, rateKey);
      this.kv().put(globalKey, rateGlobal);
      let leaseToken: string | undefined;
      if (submissionId) {
        leaseToken = crypto.randomUUID();
        const reservation: StoredReservation = {
          id: submissionId,
          leaseToken,
          leaseUntil: now + RESERVATION_LEASE_MS,
          createdAt: now,
        };
        this.kv().put(this.reservationKey(submissionId), reservation);
      }
      return {
        status: "allowed",
        ...(leaseToken ? { leaseToken } : {}),
      };
    });
    if (result.status === "allowed" && result.leaseToken) {
      await this.ensureAlarm(now);
    }
    return result;
  }

  async releaseSubmission(
    submissionId: string,
    leaseToken?: string,
  ): Promise<void> {
    if (!submissionId || typeof submissionId !== "string") return;
    const now = Date.now();
    this.mutate(() => {
      this.clearReservation(submissionId, leaseToken);
    });
    await this.ensureAlarm(now);
  }

  async acceptSubmission(
    input: ContactStateAcceptance,
  ): Promise<{ accepted: boolean }> {
    const now = Date.now();
    const accepted = this.mutate(() => this.acceptLocked(input, now));
    if (accepted) await this.ensureAlarm(now);
    return { accepted };
  }

  async acceptSubmissionWithJobs(
    input: ContactStateOutboxInput,
  ): Promise<ContactStateOutboxResult> {
    if (!Array.isArray(input.jobs) || input.jobs.length === 0) {
      throw new Error("acceptSubmissionWithJobs: at least one job is required");
    }
    const jobs: ContactStateOutboxJob[] = [];
    const kinds = new Set<ContactStateOutboxJob["kind"]>();
    for (const job of input.jobs) {
      if (job.kind !== "notification" && job.kind !== "autoreply") {
        throw new Error("acceptSubmissionWithJobs: invalid job kind");
      }
      const relay = asRecord(job.relay);
      if (!relay) {
        throw new Error("acceptSubmissionWithJobs: invalid relay payload");
      }
      if (kinds.has(job.kind)) {
        throw new Error("acceptSubmissionWithJobs: duplicate job kind");
      }
      kinds.add(job.kind);
      jobs.push({ kind: job.kind, relay });
    }

    const now = Date.now();
    const result = this.mutate((): ContactStateOutboxResult => {
      const existing = this.kv().get<StoredSubmission>(
        this.submissionKey(input.acceptance.submissionId),
      );
      if (existing) {
        this.clearReservation(
          input.acceptance.submissionId,
          input.acceptance.leaseToken,
        );
        return { accepted: true, existing: true, jobCount: 0 };
      }
      if (!this.acceptNewLocked(input.acceptance, now)) {
        return { accepted: false, existing: false, jobCount: 0 };
      }
      this.clearReservation(
        input.acceptance.submissionId,
        input.acceptance.leaseToken,
      );
      for (const job of jobs) {
        this.storePendingJobLocked(job, input.acceptance.submissionId, now);
      }
      return { accepted: true, existing: false, jobCount: jobs.length };
    });
    if (result.accepted) await this.ensureAlarm(now);
    return result;
  }

  async deliverOutboxNow(
    submissionId: string,
  ): Promise<ContactStateDeliveryStatus> {
    await this.processDueJobs(Date.now());
    await this.ensureAlarm(Date.now());
    let notificationPending = false;
    let autoReplyPending = false;
    for (const [, job] of this.kv().list<StoredJob>({ prefix: "job:" })) {
      if (!job || job.submissionId !== submissionId) continue;
      if (job.kind === "notification") notificationPending = true;
      else if (job.kind === "autoreply") autoReplyPending = true;
    }
    return { notificationPending, autoReplyPending };
  }

  async enqueueJob(input: ContactStateJobInput): Promise<{ queued: boolean }> {
    if (input.kind !== "notification" && input.kind !== "autoreply") {
      return { queued: false };
    }
    const relay = asRecord(input.relay);
    if (!relay) return { queued: false };

    const now = Date.now();
    const result = this.mutate((): { queued: boolean } => {
      if (input.acceptance && !this.acceptLocked(input.acceptance, now)) {
        return { queued: false };
      }
      this.storePendingJobLocked(
        { kind: input.kind, relay },
        input.submissionId ?? input.acceptance?.submissionId,
        now,
      );
      return { queued: true };
    });
    if (result.queued) await this.ensureAlarm(now);
    return result;
  }

  private pendingJobs(now: number): StoredJob[] {
    const jobs: StoredJob[] = [];
    for (const [, value] of this.kv().list<StoredJob>({ prefix: "job:" })) {
      if (!value) continue;
      if (
        (value.state === "pending" && value.nextAttemptAt <= now) ||
        (value.state === "sending" &&
          typeof value.leaseUntil === "number" &&
          value.leaseUntil <= now)
      ) {
        jobs.push(value);
      }
    }
    // Owner notification gets the first delivery attempt when both jobs are due
    // together; auto-reply jobs remain independent for partial delivery.
    return jobs.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "notification" ? -1 : 1;
      return a.createdAt - b.createdAt;
    });
  }

  private pendingJobCount(): number {
    let count = 0;
    for (const [, value] of this.kv().list<StoredJob>({ prefix: "job:" })) {
      if (value) count += 1;
    }
    return count;
  }

  private async processDueJobs(now: number): Promise<void> {
    const claimed: StoredJob[] = [];
    this.mutate(() => {
      for (const job of this.pendingJobs(now)) {
        const key = this.jobKey(job.id);
        const current = this.kv().get<StoredJob>(key);
        if (!current) continue;
        const token = crypto.randomUUID();
        const sending: StoredJob = {
          ...current,
          state: "sending",
          leaseToken: token,
          leaseUntil: now + JOB_LEASE_MS,
        };
        this.kv().put(key, sending);
        claimed.push(sending);
      }
    });

    const env = readStringEnv(this.env);
    for (const job of claimed) {
      let failed = false;
      let errorMessage: string | undefined;
      try {
        const idempotencyKey = job.submissionId
          ? `${job.submissionId}:${job.kind}`
          : `job:${job.id}:${job.kind}`;
        await sendStoredRelayBody(env, job.relay, job.kind, idempotencyKey);
      } catch (error) {
        failed = true;
        errorMessage = error instanceof Error ? error.message : String(error);
      }
      await this.finishJob(job, failed, errorMessage, env);
    }
  }

  private retryAlertContext(job: StoredJob, submissionId: string): string {
    const lines = [`Submission: ${submissionId}`];
    const submission = this.kv().get<StoredSubmission>(
      this.submissionKey(submissionId),
    );
    const digest = submission?.digest;
    if (digest) {
      lines.push(
        `From: ${digest.firstName} ${digest.lastName} <${digest.email}>`,
      );
      lines.push(
        `Reason: ${digest.reason || "-"}${digest.subject ? ` (${digest.subject})` : ""}`,
      );
      lines.push(`Lang: ${digest.lang}`);
      const preview = digest.message.replace(/\s+/g, " ").slice(0, 300);
      if (preview) lines.push(`Msg: ${preview}`);
      return lines.join("\n");
    }
    if (typeof job.relay.from === "string" && job.relay.from) {
      lines.push(`From: ${job.relay.from}`);
    }
    if (typeof job.relay.subject === "string" && job.relay.subject) {
      lines.push(`Subject: ${job.relay.subject}`);
    }
    return lines.join("\n");
  }

  private async finishJob(
    job: StoredJob,
    failed: boolean,
    errorMessage: string | undefined,
    env: Record<string, string>,
  ): Promise<void> {
    const now = Date.now();
    let terminalKind: StoredJob["kind"] | null = null;
    let firstRetrySubmissionId: string | undefined;
    this.mutate(() => {
      const key = this.jobKey(job.id);
      const current = this.kv().get<StoredJob>(key);
      if (!current || current.leaseToken !== job.leaseToken) return;
      if (!failed) {
        this.kv().delete(key);
        return;
      }
      const attempts = current.attempts + 1;
      if (attempts >= MAX_JOB_ATTEMPTS) {
        this.kv().delete(key);
        terminalKind = current.kind;
        return;
      }
      const pending: StoredJob = {
        ...current,
        attempts,
        state: "pending",
        nextAttemptAt: now + retryDelayMs(attempts),
        ...(errorMessage
          ? { lastError: errorMessage.slice(0, 300), lastFailedAt: now }
          : {}),
      };
      delete pending.leaseToken;
      delete pending.leaseUntil;
      this.kv().put(key, pending);
      // Report a retry only after an owned attempt actually failed and its
      // retry is durably scheduled. Legacy jobs without a submission keep
      // their existing queue-health and terminal alert behavior.
      if (attempts === 1) firstRetrySubmissionId = current.submissionId;
    });

    if (firstRetrySubmissionId) {
      const mode = import.meta.env.PROD ? "PROD" : "DEV";
      const kind = job.kind === "notification" ? "notification" : "auto-reply";
      try {
        await sendSlackMessage(
          `[MAIL-QUEUED][${mode}] ${kind} delivery attempt failed; retry scheduled\n${this.retryAlertContext(job, firstRetrySubmissionId)}`,
          env,
        );
      } catch {
        console.error("[contact-state] failed to send first retry alert");
      }
    }

    if (terminalKind) {
      const message =
        terminalKind === "notification"
          ? "[QUEUE-HEALTH] notification permanently failed after retries"
          : "[MAIL-FAIL] auto-reply permanently failed after retries";
      try {
        await sendSlackMessage(message, env);
      } catch {
        console.error("[contact-state] failed to send terminal delivery alert");
      }
    }
  }

  private async sendQueueHealth(
    now: number,
    env: Record<string, string>,
  ): Promise<void> {
    const count = this.pendingJobCount();
    if (count < HEALTH_THRESHOLD) return;
    const nextAt = this.kv().get<number>("meta:nextHealthCheckAt");
    if (typeof nextAt === "number" && now < nextAt) return;

    try {
      await sendSlackMessage(
        `[QUEUE-HEALTH] ${count} mail job(s) waiting for delivery`,
        env,
      );
    } catch {
      console.error("[contact-state] queue-health Slack alert failed");
    }

    const to = env.MAIL_TO;
    if (to) {
      try {
        await sendStoredRelayBody(
          env,
          {
            smtpAccount: "form",
            to,
            from: "Contact form queue",
            replyTo: to,
            subject: "Mail queue needs attention",
            text: `${count} queued mail job(s) are waiting for delivery.`,
            html: `<p>${count} queued mail job(s) are waiting for delivery.</p>`,
          },
          "queue-health",
          `queue-health:${now}`,
        );
      } catch {
        console.error("[contact-state] queue-health email alert failed");
      }
    }

    this.mutate(() => {
      this.kv().put("meta:nextHealthCheckAt", now + HEALTH_INTERVAL_MS);
    });
  }

  private pendingDigestRecords(): StoredSubmission[] {
    const records: StoredSubmission[] = [];
    for (const [, value] of this.kv().list<StoredSubmission>({
      prefix: "submission:",
    })) {
      if (value?.digest && value.digestPostedAt === null) records.push(value);
    }
    return records.sort((a, b) => a.acceptedAt - b.acceptedAt);
  }

  private async sendWeeklyDigest(
    now: number,
    env: Record<string, string>,
  ): Promise<void> {
    let nextDigestAt = this.kv().get<number>("meta:nextDigestAt");
    if (typeof nextDigestAt !== "number") {
      nextDigestAt = nextWeeklyDigestAt(now);
      this.mutate(() => {
        this.kv().put("meta:nextDigestAt", nextDigestAt);
      });
    }
    if (now < nextDigestAt) return;

    const records = this.pendingDigestRecords();
    if (records.length === 0) {
      this.mutate(() => {
        this.kv().put("meta:nextDigestAt", nextWeeklyDigestAt(now));
      });
      return;
    }

    const batch = buildWeeklyDigestBatch(
      records.map((record) => record.digest!),
    );
    const webhook = env.SLACK_DIGEST_WEBHOOK_URL;
    if (!webhook) {
      console.error(
        "[contact-state] SLACK_DIGEST_WEBHOOK_URL is not configured",
      );
      this.mutate(() => {
        this.kv().put("meta:nextDigestAt", now + DIGEST_RETRY_MS);
      });
      return;
    }

    try {
      await postSlackWebhook(webhook, batch.text);
      this.mutate(() => {
        for (const record of records.slice(0, batch.count)) {
          const key = this.submissionKey(record.id);
          const current = this.kv().get<StoredSubmission>(key);
          if (!current) continue;
          this.kv().put(key, {
            ...current,
            digest: null,
            digestPostedAt: now,
          } satisfies StoredSubmission);
        }
        this.kv().put(
          "meta:nextDigestAt",
          batch.count < records.length
            ? Date.now() + DIGEST_BATCH_INTERVAL_MS
            : nextWeeklyDigestAt(now),
        );
      });
    } catch {
      console.error("[contact-state] weekly digest Slack post failed");
      this.mutate(() => {
        this.kv().put("meta:nextDigestAt", now + DIGEST_RETRY_MS);
      });
    }
  }

  private cleanupReservations(now: number): void {
    this.mutate(() => {
      for (const [key, value] of Array.from(
        this.kv().list<StoredReservation>({ prefix: "reservation:" }),
      )) {
        if (!value || value.leaseUntil <= now) this.kv().delete(key);
      }
    });
  }

  private cleanup(now: number): void {
    const last = this.kv().get<number>("meta:lastCleanupAt");
    if (typeof last === "number" && now - last < CLEANUP_INTERVAL_MS) return;

    this.mutate(() => {
      const deleteExpiredBuckets = (prefix: string, windowMs: number) => {
        const entries = Array.from(this.kv().list<unknown>({ prefix }));
        for (const [key, value] of entries) {
          const times = finiteTimes(value, now, windowMs);
          if (times.length === 0) this.kv().delete(key);
          else this.kv().put(key, times);
        }
      };
      deleteExpiredBuckets("attempt:", ATTEMPT_WINDOW_MS);
      deleteExpiredBuckets("accepted:", DAY);
      deleteExpiredBuckets("rate:", DAY);

      for (const [key, value] of Array.from(
        this.kv().list<number>({ prefix: "dup:" }),
      )) {
        if (typeof value !== "number" || now - value >= DUP_WINDOW_MS) {
          this.kv().delete(key);
        }
      }
      for (const [key, value] of Array.from(
        this.kv().list<StoredReservation>({ prefix: "reservation:" }),
      )) {
        if (!value || value.leaseUntil <= now) this.kv().delete(key);
      }
      let droppedPending = 0;
      for (const [key, value] of Array.from(
        this.kv().list<StoredSubmission>({ prefix: "submission:" }),
      )) {
        if (!value) continue;
        if (now - value.acceptedAt >= MAX_PENDING_SUBMISSION_AGE_MS) {
          this.kv().delete(key);
          if (value.digest) droppedPending += 1;
          continue;
        }
        if (
          value.digestPostedAt !== null &&
          now - value.digestPostedAt >= SUBMISSION_RETENTION_MS
        ) {
          this.kv().delete(key);
        }
      }
      if (droppedPending > 0) {
        console.warn(
          "[contact-state] dropped expired unposted submission records",
          droppedPending,
        );
      }
      this.kv().put("meta:lastCleanupAt", now);
    });
  }

  private computeNextAlarm(now: number): number | null {
    let next: number | null = null;
    const consider = (at: number) => {
      if (!Number.isFinite(at)) return;
      if (next === null || at < next) next = at;
    };

    for (const [, job] of this.kv().list<StoredJob>({ prefix: "job:" })) {
      if (!job) continue;
      if (job.state === "pending") consider(job.nextAttemptAt);
      else if (job.state === "sending" && typeof job.leaseUntil === "number") {
        consider(job.leaseUntil);
      }
    }
    const nextDigest = this.kv().get<number>("meta:nextDigestAt");
    if (typeof nextDigest === "number") consider(nextDigest);
    const disposableNextRefreshAt = this.disposableSnapshot.nextRefreshAt();
    if (disposableNextRefreshAt !== null) consider(disposableNextRefreshAt);
    for (const [, reservation] of this.kv().list<StoredReservation>({
      prefix: "reservation:",
    })) {
      if (reservation) consider(reservation.leaseUntil);
    }
    if (this.pendingJobCount() >= HEALTH_THRESHOLD) {
      const nextHealth = this.kv().get<number>("meta:nextHealthCheckAt");
      consider(typeof nextHealth === "number" ? nextHealth : now);
    }
    return next;
  }

  private async scheduleNextAlarm(now: number): Promise<void> {
    const next = this.computeNextAlarm(now);
    if (next === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.max(next, now + 100));
  }

  private async ensureAlarm(now: number): Promise<void> {
    await this.scheduleNextAlarm(now);
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    const env = readStringEnv(this.env);
    try {
      this.cleanupReservations(now);
    } catch {
      console.error("[contact-state] reservation cleanup pass failed");
    }
    try {
      await this.ensureDisposableSnapshot(now);
    } catch {
      console.error("[contact-state] disposable snapshot refresh pass failed");
    }
    try {
      await this.processDueJobs(now);
    } catch {
      console.error("[contact-state] retry pass failed");
    }
    try {
      await this.sendQueueHealth(now, env);
    } catch {
      console.error("[contact-state] queue-health pass failed");
    }
    try {
      await this.sendWeeklyDigest(now, env);
    } catch {
      console.error("[contact-state] weekly digest pass failed");
    }
    try {
      this.cleanup(now);
    } catch {
      console.error("[contact-state] cleanup pass failed");
    }
    await this.scheduleNextAlarm(Date.now());
  }
}
