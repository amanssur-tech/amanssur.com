// Generic, bounded blocklist matching. Live rule values come from private
// Worker configuration and are never stored in this public repository.
import type { ContactFormSubmission } from "@/lib/mail/types";

export type BlocklistConfig = {
  emails?: string[];
  domains?: string[];
  ips?: string[];
  names?: string[];
  companies?: string[];
  messagePatterns?: string[];
};

const MAX_RULES_PER_FIELD = 500;
const MAX_RULE_LENGTH = 300;
const MAX_MESSAGE_SCAN = 1_000;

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

/** Normalize a hostname or host-like value into lowercase ASCII without a trailing dot. */
export function normalizeHost(value: string | undefined): string {
  let raw = (value ?? "").trim();
  if (!raw || /\s/.test(raw)) return "";
  if (raw.includes("@") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    raw = raw.slice(raw.lastIndexOf("@") + 1);
  }
  let host: string;
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
    host = new URL(hasScheme ? raw : `http://${raw}`).hostname;
  } catch {
    return "";
  }
  host = host.toLowerCase().replace(/\.+$/, "");
  if (!host || host.includes(" ")) return "";
  let nonAscii = false;
  for (let i = 0; i < host.length; i += 1) {
    if (host.charCodeAt(i) > 127) {
      nonAscii = true;
      break;
    }
  }
  if (nonAscii) {
    try {
      host = new URL(`http://${host}`).hostname
        .toLowerCase()
        .replace(/\.+$/, "");
    } catch {
      return "";
    }
  }
  return host;
}

function cleanHostRules(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const host = normalizeHost(item);
    if (!host || host.length > MAX_RULE_LENGTH || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
    if (out.length >= MAX_RULES_PER_FIELD) break;
  }
  return out;
}

/** Parse the optional private JSON rule set; malformed data is ignored. */
export function parseBlocklist(raw: string | undefined): BlocklistConfig {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return {};
    }
    const record = parsed as Record<string, unknown>;
    // `websites` is accepted only for compatibility with a deployed secret
    // from before host rules were consolidated into one domain bucket.
    const legacyHosts = Array.isArray(record.websites) ? record.websites : [];
    const domainInput = [
      ...(Array.isArray(record.domains) ? record.domains : []),
      ...legacyHosts,
    ];
    return {
      emails: cleanRules(record.emails),
      domains: cleanHostRules(domainInput),
      ips: cleanRules(record.ips),
      names: cleanRules(record.names),
      companies: cleanRules(record.companies),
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

function hostMatchesDomain(host: string, rule: string): boolean {
  return host === rule || host.endsWith(`.${rule}`);
}

function hasDomainMatch(list: string[] | undefined, host: string): boolean {
  if (!list?.length || !host) return false;
  return list.some((rule) => hostMatchesDomain(host, rule));
}

function hasListMatch(list: string[] | undefined, value: string): boolean {
  if (!list?.length || !value) return false;
  return list.includes(value);
}

function hasSubstringMatch(list: string[] | undefined, value: string): boolean {
  if (!list?.length || !value) return false;
  return list.some((rule) => value.includes(rule));
}

/**
 * Extract hostnames from explicit http(s):// and www. URLs in the bounded
 * message. URL parsing does no network resolution and handles ports, paths,
 * credentials and percent-encoded hosts.
 */
export function extractMessageHosts(message: string | undefined): string[] {
  const text = (message ?? "").slice(0, MAX_MESSAGE_SCAN);
  const hosts: string[] = [];
  const tokens = text.split(/[\s<>"']+/);
  for (const raw of tokens) {
    if (!raw) continue;
    const token = raw.replace(/^[([{]+/, "");
    const lower = token.toLowerCase();
    let start = -1;
    for (const scheme of ["https://", "http://"]) {
      const index = lower.indexOf(scheme);
      if (
        index >= 0 &&
        (start < 0 || index < start) &&
        (index === 0 || !/[a-z0-9]/i.test(token[index - 1] ?? ""))
      ) {
        start = index;
      }
    }
    if (start < 0) {
      let index = lower.indexOf("www.");
      while (index >= 0) {
        const previous = token[index - 1];
        if (index === 0 || !/[a-z0-9.-]/i.test(previous ?? "")) {
          start = index;
          break;
        }
        index = lower.indexOf("www.", index + 1);
      }
    }
    if (start < 0) continue;
    const fromStart = token.slice(start);
    const candidate =
      lower.slice(start, start + 4) === "www."
        ? `https://${fromStart}`
        : fromStart;
    const trimmed = candidate.replace(/[)\]}>.,;:!?'"]+$/g, "");
    try {
      const host = normalizeHost(new URL(trimmed).hostname);
      if (host) hosts.push(host);
    } catch {
      // Ignore malformed URL-like tokens.
    }
  }
  return hosts;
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
  if (hasDomainMatch(config.domains, normalizeHost(data.email))) return true;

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
  if (hasDomainMatch(config.domains, normalizeHost(data.website))) {
    return true;
  }
  for (const host of extractMessageHosts(data.message)) {
    if (hasDomainMatch(config.domains, host)) return true;
  }
  if (hasSubstringMatch(config.messagePatterns, message)) return true;
  return false;
}
