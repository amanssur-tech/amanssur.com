// Contact validation, email-domain policy and submission fingerprinting.

import { z } from "zod";
import { isDisposableDomain } from "@/lib/antispam/disposable";
import type { ContactFormSubmission, Reason } from "@/lib/mail/types";
import { LANGUAGE_CODES, type Lang } from "@/lib/i18n/locale";
import { normalizePhone, normalizeWebsite } from "@/lib/contact/transform";
import {
  CONTACT_LIMITS,
  isContactFieldName,
  type ContactFieldErrorCode,
  type ContactFieldErrors,
} from "./form-contract";

export class ContactValidationError extends Error {
  readonly fields: ContactFieldErrors;
  readonly generic: boolean;

  constructor(fields: ContactFieldErrors, generic = false) {
    super("Invalid contact form fields");
    this.name = "ContactValidationError";
    this.fields = fields;
    this.generic = generic;
  }
}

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
      .max(CONTACT_LIMITS.firstName, "firstName too long"),
    lastName: z
      .string()
      .trim()
      .min(1, "lastName required")
      .max(CONTACT_LIMITS.lastName, "lastName too long"),
    email: z.email("invalid email").max(CONTACT_LIMITS.email, "email too long"),
    phone: z.string().max(CONTACT_LIMITS.phone, "phone too long").optional(),
    company: z
      .string()
      .max(CONTACT_LIMITS.company, "company too long")
      .optional(),
    website: z
      .string()
      .max(CONTACT_LIMITS.website, "website too long")
      .optional(),
    message: z
      .string()
      .trim()
      .min(1, "message required")
      .max(CONTACT_LIMITS.message, "message too long"),
    reason: z.enum([
      "recruitment",
      "collaboration",
      "speaking",
      "interview",
      "other",
    ] as [Reason, ...Reason[]]),
    subjectOther: z
      .string()
      .trim()
      .max(CONTACT_LIMITS.subject, "subject too long")
      .optional(),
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
        path: ["contactGuard"],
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
          path: ["subjectOther"],
          message: 'Subject required for "Other".',
        });
      }
    }
  });

export type ContactData = z.infer<typeof ContactSchema>;

function collectFieldErrors(error: z.ZodError): {
  fields: ContactFieldErrors;
  generic: boolean;
} {
  const fields: ContactFieldErrors = {};
  let generic = false;
  for (const issue of error.issues) {
    const rawField = issue.path[0];
    if (typeof rawField !== "string" || rawField === "contactGuard") {
      generic = true;
      continue;
    }
    const field = rawField === "subjectOther" ? "subject" : rawField;
    if (!isContactFieldName(field)) {
      generic = true;
      continue;
    }
    if (fields[field]) continue;
    const message = issue.message.toLowerCase();
    let code: ContactFieldErrorCode = "invalid";
    if (
      field === "email" &&
      (message.includes("invalid email") || issue.code === "invalid_format")
    ) {
      code = "invalidEmail";
    } else if (message.includes("too long")) {
      code = "tooLong";
    } else if (message.includes("required")) {
      code = field === "consent" ? "consentRequired" : "required";
    } else if (field === "reason") {
      code = "invalidReason";
    } else if (field === "consent") {
      code = "consentRequired";
    }
    fields[field] = code;
  }
  return { fields, generic };
}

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
    const { fields, generic } = collectFieldErrors(parsed.error);
    throw new ContactValidationError(fields, generic);
  }
  const data = parsed.data;
  return { data, lang: data.lang };
}
