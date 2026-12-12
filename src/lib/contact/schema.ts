// src/lib/contact/schema.ts
// Validation & guards for the contact API: zod schema, rate limit, email domain checks.

import { z } from "zod";
import { isDisposableDomain } from "@/lib/antispam/disposable";
import type { Reason } from "@/lib/mail/types";

/** Read env from Cloudflare-compatible env, with fallback. */
function env(key: string, cfEnv?: Record<string, string>): string | undefined {
  if (cfEnv && key in cfEnv) return cfEnv[key];
  console.warn("[schema.env] Key not found:", key);
  return undefined;
}

/** Extract domain from an email address; returns null if not parseable */
export function parseDomain(addr: string): string | null {
  const match = /@([^@>\s]+)$/.exec(String(addr).trim());
  return match?.[1]?.toLowerCase() ?? null;
}

/** Allow list / block list logic can be extended later. For now: reject disposable domains. */
export function isDisposableDomainWithEnv(domain: string): boolean {
  if (!domain) return false;
  // Base disposable list
  if (isDisposableDomain(domain)) return true;
  // Optional extra comma-separated list from env (e.g., "yopmail.com,trashmail.com")
  const runtimeEnv =
    typeof globalThis === "undefined"
      ? undefined
      : ((globalThis as Record<string, unknown>).env as
          | Record<string, string>
          | undefined);
  const extra = env("DISPOSABLE_EXTRA", runtimeEnv);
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

/** Simple check: currently just ensures domain is not disposable */
export function isAllowedEmail(email: string): boolean {
  const domain = parseDomain(email);
  if (!domain) return false;
  if (isDisposableDomainWithEnv(domain)) return false;
  return true;
}

// ---------------- Rate limiting ----------------
// Lightweight in-memory window counter (good enough for dev / single-node).
// In serverless prod, prefer a durable store (KV/Redis) — we already have a Worker setup for queues.

const WINDOW_MS = 60_000; // 1 minute
const MAX_PER_WINDOW = 5; // max submissions per IP per WINDOW_MS

const rl = new Map<string, { count: number; windowStart: number }>();
// An isolate lives for a long time, so an unbounded map is a leak: prune expired
// windows once it grows past this many distinct IPs. Live entries beyond the cap
// are dropped oldest-first; a dropped IP simply starts a fresh window.
const MAX_ENTRIES = 5_000;

function prune(now: number): void {
  if (rl.size < MAX_ENTRIES) return;
  for (const [key, entry] of rl) {
    if (now - entry.windowStart > WINDOW_MS) rl.delete(key);
  }
  while (rl.size >= MAX_ENTRIES) {
    const oldest = rl.keys().next().value;
    if (oldest === undefined) break;
    rl.delete(oldest);
  }
}

export function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  prune(now);
  const e = rl.get(ip);
  if (!e) {
    rl.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (now - e.windowStart > WINDOW_MS) {
    rl.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (e.count >= MAX_PER_WINDOW) return false;
  e.count += 1;
  return true;
}

// ---------------- Zod schema ----------------

export const ContactSchema = z
  .object({
    firstName: z.string().min(1, "firstName required").max(50, "firstName too long"),
    lastName: z.string().min(1, "lastName required").max(50, "lastName too long"),
    email: z.string().email("invalid email").max(100, "email too long"),
    phone: z.string().max(25, "phone too long").optional(),
    company: z.string().max(100, "company too long").optional(),
    website: z.string().max(200, "website too long").optional(),
    message: z.string().min(1, "message required").max(1000, "message too long"),
    reason: z.enum([
      "recruitment",
      "collaboration",
      "speaking",
      "interview",
      "other",
    ] as [Reason, ...Reason[]]),
    subjectOther: z.string().max(100, "subject too long").optional(),
    lang: z.enum(["en", "de"]),
    // Consent is required; the form sends "on" for a checked box, normalized in parseAndValidate.
    consent: z.string().refine((v) => v === "true", "consent required"),
    // Honeypot — must be blank
    middleName: z.string().max(100).optional().default(""),
  })
  .superRefine((data, ctx) => {
    // Honeypot trigger
    if (data.middleName && data.middleName.trim() !== "") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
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
          code: z.ZodIssueCode.custom,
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
