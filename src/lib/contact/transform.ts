// Contact normalization and email-field mapping helpers.

import type { Reason } from "@/lib/mail/types";
import { getProps, type Lang } from "@/lib/i18n";

/** Basic trimming utility (keeps empty string as undefined if input is blank). */
export function sanitize(input?: string | null): string | undefined {
  if (input == null) return undefined;
  const s = String(input).trim();
  return s.length ? s : undefined;
}

/** Escape minimal HTML entities for safe embedding in emails (if needed). */
export function escapeHtml(str: string): string {
  return str.replaceAll(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

/** Normalize a website/url string: add https:// when missing, trim spaces. */
export function normalizeWebsite(url?: string | null): string | undefined {
  const s = sanitize(url);
  if (!s) return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s;
  return `https://${s}`;
}

/**
 * Normalize a phone string to a consistent digit form, preserving one leading plus.
 * Common international separators (spaces, parentheses, hyphens) are accepted input
 * but are removed so equivalent formatting hashes and displays the same.
 */
export function normalizePhone(phone?: string | null): string | undefined {
  const s = sanitize(phone);
  if (!s) return undefined;
  const hasLeadingPlus = /^\s*\(?\s*\+/.test(s);
  // Convert Persian and Arabic-Indic numerals before stripping separators.
  const digits = s
    .replaceAll(/[\u0660-\u0669]/g, (digit) =>
      String(digit.charCodeAt(0) - 0x0660),
    )
    .replaceAll(/[\u06f0-\u06f9]/g, (digit) =>
      String(digit.charCodeAt(0) - 0x06f0),
    )
    .replaceAll(/\D/g, "");
  if (!digits) return undefined;
  return hasLeadingPlus ? `+${digits}` : digits;
}

/** Map a short lang code to a friendly name (for emails or logs). */
export function langFullName(lang: Lang): string {
  if (lang === "de") return "German";
  if (lang === "fa-AF") return "Persian (Dari)";
  return "English";
}

/**
 * Map an internal Reason enum to a localized label using i18n files.
 * Falls back to the raw reason if a label cannot be found.
 */
export function mapReasonToLabel(
  lang: Lang,
  reason?: Reason,
): string | undefined {
  if (!reason) return undefined;
  const contact = getProps(lang, "contact");
  const form = (contact as Record<string, unknown>).form as Record<
    string,
    string
  >;
  const reasonKeyMap: Record<Reason, keyof typeof form> = {
    recruitment: "reasonRecruitment",
    collaboration: "reasonCollaboration",
    speaking: "reasonEvent",
    interview: "reasonInterview",
    other: "reasonOther",
  } as const;
  const key = reasonKeyMap[reason];
  const label = form?.[key];
  return typeof label === "string" && label ? label : reason;
}
