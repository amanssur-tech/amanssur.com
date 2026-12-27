// Shared contact-form limits, field error codes and rate-limit copy helpers.
// Kept free of server-only imports so the Svelte island and API use one contract.

export const CONTACT_LIMITS = {
  firstName: 50,
  lastName: 50,
  email: 100,
  phone: 25,
  company: 100,
  website: 200,
  subject: 100,
  message: 1000,
} as const;

export const MESSAGE_COUNTER_THRESHOLD = Math.floor(
  CONTACT_LIMITS.message * 0.8,
);

export const CONTACT_REASONS = [
  "recruitment",
  "collaboration",
  "speaking",
  "interview",
  "other",
] as const;

export type ContactReason = (typeof CONTACT_REASONS)[number];

export function isContactReason(value: string): value is ContactReason {
  return (CONTACT_REASONS as readonly string[]).includes(value);
}

export const CONTACT_FIELD_NAMES = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "company",
  "website",
  "reason",
  "subject",
  "message",
  "consent",
] as const;

export type ContactFieldName = (typeof CONTACT_FIELD_NAMES)[number];

export type ContactFieldErrorCode =
  | "required"
  | "tooLong"
  | "invalidEmail"
  | "invalidReason"
  | "consentRequired"
  | "invalid";

export type ContactFieldErrors = Partial<
  Record<ContactFieldName, ContactFieldErrorCode>
>;

export type RateLimitLabels = {
  rateLimitRetry: string;
  rateLimitSeconds: string;
  rateLimitOneSecond: string;
  rateLimitMinutes: string;
  rateLimitOneMinute: string;
};

export function isContactFieldName(value: string): value is ContactFieldName {
  return (CONTACT_FIELD_NAMES as readonly string[]).includes(value);
}

export function formatRateLimitDuration(
  seconds: number,
  labels: RateLimitLabels,
): string {
  const total = Math.max(1, Math.ceil(seconds));
  let duration: string;
  if (total < 60) {
    duration = (
      total === 1 ? labels.rateLimitOneSecond : labels.rateLimitSeconds
    ).replace("{count}", String(total));
  } else {
    const minutes = Math.ceil(total / 60);
    duration = (
      minutes === 1 ? labels.rateLimitOneMinute : labels.rateLimitMinutes
    ).replace("{count}", String(minutes));
  }
  return labels.rateLimitRetry.replace("{duration}", duration);
}
