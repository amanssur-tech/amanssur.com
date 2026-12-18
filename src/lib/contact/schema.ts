// Contact validation, email-domain policy and per-isolate rate limits.

import { z } from "zod";
import { isDisposableDomain } from "@/lib/antispam/disposable";
import type { ContactFormSubmission, Reason } from "@/lib/mail/types";
import { normalizePhone, normalizeWebsite } from "@/lib/contact/transform";

/** Extract domain from an email address; returns null if not parseable */
export function parseDomain(addr: string): string | null {
  const match = /@([^@>\s]+)$/.exec(String(addr).trim());
  return match?.[1]?.toLowerCase() ?? null;
}

/** Allow list / block list logic can be extended later. For now: reject disposable domains. */
export function isDisposableDomainWithEnv(
  domain: string,
  runtimeEnv?: Record<string, string>,
): boolean {
  if (!domain) return false;
  // Base disposable list
  if (isDisposableDomain(domain)) return true;
  // Optional extra comma-separated list from env (e.g., "yopmail.com,trashmail.com")
  const extra = runtimeEnv?.DISPOSABLE_EXTRA;
  if (extra) {
    const set = new Set(
      extra
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    if (set.has(domain.toLowerCase())) return true;
  }
  return false;
}

/** True when the address parses and its domain is not on the disposable list. */
export function isAllowedEmail(email: string): boolean {
  const domain = parseDomain(email);
  if (!domain) return false;
  if (isDisposableDomainWithEnv(domain)) return false;
  return true;
}

// Counters are in memory and per isolate: they shape single-source abuse, not a
// distributed flood (the edge handles that). No durable store.
// Attempts reject raw floods before validation; accepted submissions have their
// own cooldown, rolling windows and a duplicate window keyed by the payload.

const ATTEMPT_WINDOW_MS = 60_000;
const ATTEMPT_MAX = 5;
const ATTEMPT_MAX_ENTRIES = 5_000;

const attempts = new Map<string, { count: number; windowStart: number }>();

function pruneAttempts(now: number): void {
  if (attempts.size < ATTEMPT_MAX_ENTRIES) return;
  for (const [key, entry] of attempts) {
    if (now - entry.windowStart > ATTEMPT_WINDOW_MS) attempts.delete(key);
  }
  while (attempts.size >= ATTEMPT_MAX_ENTRIES) {
    const oldest = attempts.keys().next().value;
    if (oldest === undefined) break;
    attempts.delete(oldest);
  }
}

export function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  pruneAttempts(now);
  const entry = attempts.get(ip);
  if (!entry) {
    attempts.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (now - entry.windowStart > ATTEMPT_WINDOW_MS) {
    attempts.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= ATTEMPT_MAX) return false;
  entry.count += 1;
  return true;
}

// Accepted-submission limits. Only a submission that passed validation reaches
// this check, so a typo can be corrected without burning the daily budget.
const COOLDOWN_MS = 5_000;
const FIVE_MIN_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_FIVE_MIN = 3;
const MAX_HOUR = 5;
const MAX_DAY = 10;
const SUBMISSION_MAX_ENTRIES = 5_000;

const submissions = new Map<string, number[]>();

function pruneSubmissions(now: number): void {
  if (submissions.size < SUBMISSION_MAX_ENTRIES) return;
  for (const [key, times] of submissions) {
    const last = times[times.length - 1];
    if (last === undefined || now - last > DAY_MS) submissions.delete(key);
  }
  while (submissions.size >= SUBMISSION_MAX_ENTRIES) {
    const oldest = submissions.keys().next().value;
    if (oldest === undefined) break;
    submissions.delete(oldest);
  }
}

/** Checks the accepted-submission allowance without consuming it. */
export function checkSubmissionLimits(ip: string): boolean {
  const now = Date.now();
  pruneSubmissions(now);

  const times = (submissions.get(ip) ?? []).filter((t) => now - t < DAY_MS);
  const last = times[times.length - 1];
  if (last !== undefined && now - last < COOLDOWN_MS) return false;

  const within = (ms: number) => times.filter((t) => now - t < ms).length;
  if (within(FIVE_MIN_MS) >= MAX_FIVE_MIN) return false;
  if (within(HOUR_MS) >= MAX_HOUR) return false;
  if (times.length >= MAX_DAY) return false;
  return true;
}

/** Records a submission only after delivery or durable queue acceptance. */
export function recordSubmission(ip: string): void {
  const now = Date.now();
  pruneSubmissions(now);
  const times = (submissions.get(ip) ?? []).filter((t) => now - t < DAY_MS);
  times.push(now);
  submissions.set(ip, times);
}

function collapseWhitespace(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** Hashes every meaningful normalized field so a corrected retry is not a duplicate. */
export async function submissionFingerprint(
  data: ContactFormSubmission,
): Promise<string> {
  const normalized = [
    collapseWhitespace(data.firstName),
    collapseWhitespace(data.lastName),
    (data.email ?? "").trim().toLowerCase(),
    normalizePhone(data.phone) ?? "",
    collapseWhitespace(data.company),
    normalizeWebsite(data.website) ?? "",
    data.reason ?? "",
    data.reason === "other" ? collapseWhitespace(data.subjectOther) : "",
    collapseWhitespace(data.message),
  ];
  const buffer = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(normalized)),
  );
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const DUPLICATE_WINDOW_MS = 10 * 60_000;
const DUPLICATE_MAX_ENTRIES = 5_000;

const duplicates = new Map<string, number>();

function pruneDuplicates(now: number): void {
  if (duplicates.size < DUPLICATE_MAX_ENTRIES) return;
  for (const [key, seen] of duplicates) {
    if (now - seen > DUPLICATE_WINDOW_MS) duplicates.delete(key);
  }
  while (duplicates.size >= DUPLICATE_MAX_ENTRIES) {
    const oldest = duplicates.keys().next().value;
    if (oldest === undefined) break;
    duplicates.delete(oldest);
  }
}

/** True when the same payload was accepted within the duplicate window. */
export function isDuplicate(key: string): boolean {
  const now = Date.now();
  pruneDuplicates(now);
  const seen = duplicates.get(key);
  return seen !== undefined && now - seen < DUPLICATE_WINDOW_MS;
}

/** Records a payload after it has been delivered or queued. */
export function rememberDuplicate(key: string): void {
  duplicates.set(key, Date.now());
}

// ---------------- Zod schema ----------------

export const ContactSchema = z
  .object({
    firstName: z.string().trim().min(1, "firstName required").max(50, "firstName too long"),
    lastName: z.string().trim().min(1, "lastName required").max(50, "lastName too long"),
    email: z.email("invalid email").max(100, "email too long"),
    phone: z.string().max(25, "phone too long").optional(),
    company: z.string().max(100, "company too long").optional(),
    website: z.string().max(200, "website too long").optional(),
    message: z.string().trim().min(1, "message required").max(1000, "message too long"),
    reason: z.enum([
      "recruitment",
      "collaboration",
      "speaking",
      "interview",
      "other",
    ] as [Reason, ...Reason[]]),
    subjectOther: z.string().trim().max(100, "subject too long").optional(),
    lang: z.enum(["en", "de"]),
    // Consent is required; the form sends "on" for a checked box, normalized in parseAndValidate.
    consent: z.string().refine((v) => v === "true", "consent required"),
    // Honeypot — must be blank; name kept away from autofill tokens
    contactGuard: z.string().max(100).optional().default(""),
  })
  .superRefine((data, ctx) => {
    // Honeypot trigger
    if (data.contactGuard && data.contactGuard.trim() !== "") {
      ctx.addIssue({
        code: "custom",
        message: "Bot detected (honeypot).",
      });
    }

    // Disposable / disallowed email domains are checked by the API route, which
    // knows about EMAIL_ALLOWLIST; checking here would reject allowlisted addresses.

    // If reason is 'other', subjectOther should be present (short but non-empty)
    if (data.reason === "other") {
      const s = (data.subjectOther || "").trim();
      if (!s) {
        ctx.addIssue({
          code: "custom",
          message: 'Subject required for "Other".',
        });
      }
    }
  });

export type ContactData = z.infer<typeof ContactSchema>;

// Wrap parsing from FormData → typed ContactData.
export function parseAndValidate(form: FormData): {
  data: ContactData;
  lang: "en" | "de";
} {
  // Convert FormData to a plain object
  const obj: Record<string, string> = {};
  for (const [k, v] of form.entries())
    obj[k] = typeof v === "string" ? v : String(v);

  // Compatibility: form sends `subject` only when reason === 'other'. Map it to `subjectOther`.
  const reasonVal = typeof obj.reason === "string" ? obj.reason : "";
  if (
    reasonVal === "other" &&
    !obj.subjectOther &&
    typeof obj.subject === "string" &&
    obj.subject.trim()
  ) {
    obj.subjectOther = obj.subject;
  }
  // If reason is not 'other', drop stray `subject` field so it doesn't interfere downstream.
  if (reasonVal !== "other" && "subject" in obj) {
    delete obj.subject;
  }

  // A checked checkbox submits "on"; normalize it to what the schema expects.
  obj.consent = obj.consent === "on" || obj.consent === "true" ? "true" : "";

  const parsed = ContactSchema.safeParse(obj);
  if (!parsed.success) {
    throw parsed.error;
  }
  const data = parsed.data;
  return { data, lang: data.lang };
}
