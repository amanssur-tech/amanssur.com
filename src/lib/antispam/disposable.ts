// Disposable email domains from a bounded, bundled offline snapshot.
// Source and refresh procedure: scripts/contact/update-disposable-domains.mjs.
import { DISPOSABLE_DOMAINS_SNAPSHOT } from "./disposable-domains";

const disposableDomains = new Set(DISPOSABLE_DOMAINS_SNAPSHOT.split("\n"));

function normalizeDomain(domain: string): string {
  let host = (domain ?? "").trim().toLowerCase().replace(/\.+$/, "");
  if (!host) return "";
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

function matchesDomainOrParent(host: string, rules: Set<string>): boolean {
  let candidate = host;
  while (candidate.includes(".")) {
    if (rules.has(candidate)) return true;
    candidate = candidate.slice(candidate.indexOf(".") + 1);
  }
  return false;
}

/** True when the domain or one of its parent domains is on the disposable list. */
export function isDisposableDomain(domain: string): boolean {
  const host = normalizeDomain(domain);
  if (!host) return false;
  return matchesDomainOrParent(host, disposableDomains);
}
