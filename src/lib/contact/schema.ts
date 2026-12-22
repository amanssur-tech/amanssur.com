// Contact validation, email-domain policy and submission fingerprinting.

import { z } from "zod";
import { isDisposableDomain } from "@/lib/antispam/disposable";
import type { ContactFormSubmission, Reason } from "@/lib/mail/types";
import { LANGUAGE_CODES, type Lang } from "@/lib/i18n";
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
  // Base disposable snapshot, including subdomains of listed domains.
  if (isDisposableDomain(domain)) return true;
  // Optional extra comma-separated list from env (e.g., "yopmail.com,trashmail.com")
  const extra = runtimeEnv?.DISPOSABLE_EXTRA;
  if (!extra) return false;
  const set = new Set(
    extra
      .split(",")
      .map((s) => s.trim().toLowerCase().replace(/\.+$/, ""))
      .filter(Boolean),
  );
  let host = domain.trim().toLowerCase().replace(/\.+$/, "");
  while (host.includes(".")) {
    if (set.has(host)) return true;
    host = host.slice(host.indexOf(".") + 1);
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

// ---------------- Zod schema ----------------

export const ContactSchema = z
  .object({
    firstName: z
      .string()
      .trim()
      .min(1, "firstName required")
      .max(50, "firstName too long"),
    lastName: z
      .string()
      .trim()
      .min(1, "lastName required")
      .max(50, "lastName too long"),
    email: z.email("invalid email").max(100, "email too long"),
    phone: z.string().max(25, "phone too long").optional(),
    company: z.string().max(100, "company too long").optional(),
    website: z.string().max(200, "website too long").optional(),
    message: z
      .string()
      .trim()
      .min(1, "message required")
      .max(1000, "message too long"),
    reason: z.enum([
      "recruitment",
      "collaboration",
      "speaking",
      "interview",
      "other",
    ] as [Reason, ...Reason[]]),
    subjectOther: z.string().trim().max(100, "subject too long").optional(),
    lang: z.enum(LANGUAGE_CODES),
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
  lang: Lang;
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
