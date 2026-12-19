// Generic, bounded blocklist matching. Live rule values come from private
// Worker configuration and are never stored in this public repository.
import type { ContactFormSubmission } from "@/lib/mail/types";
import { normalizeWebsite } from "./transform";

export type BlocklistConfig = {
  emails?: string[];
  domains?: string[];
  ips?: string[];
  names?: string[];
  companies?: string[];
  websites?: string[];
  messagePatterns?: string[];
};

const MAX_RULES_PER_FIELD = 500;
const MAX_RULE_LENGTH = 300;

function normalizeText(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function cleanRules(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => normalizeText(item))
    .filter((item) => item.length > 0 && item.length <= MAX_RULE_LENGTH)
    .slice(0, MAX_RULES_PER_FIELD);
}

/** Parse the optional private JSON rule set; malformed data is ignored. */
export function parseBlocklist(raw: string | undefined): BlocklistConfig {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const record = parsed as Record<string, unknown>;
    return {
      emails: cleanRules(record.emails),
      domains: cleanRules(record.domains),
      ips: cleanRules(record.ips),
      names: cleanRules(record.names),
      companies: cleanRules(record.companies),
      websites: cleanWebsiteRules(record.websites),
      messagePatterns: cleanRules(record.messagePatterns),
    };
  } catch {
    console.warn("[contact-blocklist] ignoring malformed blocklist config");
    return {};
  }
}

function normalizeEmail(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function normalizeDomain(value: string | undefined): string {
  const emailDomain = /@([^@>\s]+)$/.exec((value ?? "").trim());
  return (emailDomain?.[1] ?? "").toLowerCase().replace(/\.$/, "");
}

function normalizeWebsiteValue(value: string | undefined): string {
  const normalized = normalizeWebsite(value);
  return normalized ? normalized.toLowerCase().replace(/\/$/, "") : "";
}

function cleanWebsiteRules(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => normalizeWebsiteValue(item.trim()))
    .filter((item) => item.length > 0 && item.length <= MAX_RULE_LENGTH)
    .slice(0, MAX_RULES_PER_FIELD);
}

function hasListMatch(list: string[] | undefined, value: string): boolean {
  if (!list?.length || !value) return false;
  return list.includes(value);
}

function hasSubstringMatch(
  list: string[] | undefined,
  value: string,
): boolean {
  if (!list?.length || !value) return false;
  return list.some((rule) => value.includes(rule));
}

export function isBlockedSubmission(
  data: ContactFormSubmission,
  ip: string,
  config: BlocklistConfig,
): boolean {
  const fullName = normalizeText(`${data.firstName} ${data.lastName}`);
  const message = normalizeText(data.message);

  if (hasListMatch(config.ips, normalizeText(ip))) return true;
  if (hasListMatch(config.emails, normalizeEmail(data.email))) return true;
  if (hasListMatch(config.domains, normalizeDomain(data.email))) return true;

  const names = config.names ?? [];
  const fullNameRule = names.find((rule) => rule === fullName);
  if (fullNameRule !== undefined) return true;
  if (
    hasListMatch(names, normalizeText(data.firstName)) ||
    hasListMatch(names, normalizeText(data.lastName))
  ) {
    return true;
  }

  if (hasListMatch(config.companies, normalizeText(data.company))) return true;
  if (hasListMatch(config.websites, normalizeWebsiteValue(data.website))) {
    return true;
  }
  if (hasSubstringMatch(config.messagePatterns, message)) return true;
  return false;
}
