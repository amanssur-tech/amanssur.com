// Disposable email domain matching, snapshot validation and bounded fetching.
// The snapshot itself lives in the ContactState Durable Object; this module
// contains no bundled list and never runs at build time.
export const DISPOSABLE_SOURCE_URL =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf";
export const DISPOSABLE_SOURCE_LABEL =
  "https://github.com/disposable-email-domains/disposable-email-domains (CC0 1.0 Universal)";

export const DISPOSABLE_MAX_DOMAINS = 20_000;
export const DISPOSABLE_MIN_DOMAINS = 100;
export const DISPOSABLE_MAX_BYTES = 512 * 1024;
export const DISPOSABLE_MAX_HOST_LENGTH = 253;
export const DISPOSABLE_MAX_REMOVAL_RATIO = 0.5;

export const DISPOSABLE_REFRESH_INTERVAL_MS = 14 * 24 * 60 * 60 * 1_000;
export const DISPOSABLE_RETRY_INTERVAL_MS = 24 * 60 * 60 * 1_000;
export const DISPOSABLE_FETCH_TIMEOUT_MS = 8_000;
export const DISPOSABLE_FETCH_ATTEMPTS = 3;
export const DISPOSABLE_RETRY_DELAY_MS = 500;

export class DisposableSnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DisposableSnapshotError";
  }
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** Normalize an email domain or host for matching. */
export function normalizeDomain(domain: string): string {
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

function normalizeSnapshotHost(raw: string): string | null {
  let host = raw.trim().toLowerCase();
  if (!host || host.startsWith("#") || host.startsWith("!")) return null;
  host = host.replace(/^[*@.]+/, "").replace(/\.+$/, "");
  if (!host || host.includes("/") || host.includes("@") || /\s/.test(host)) {
    return null;
  }
  try {
    host = new URL(`http://${host}`).hostname.toLowerCase().replace(/\.+$/, "");
  } catch {
    return null;
  }
  if (
    !host ||
    host.length > DISPOSABLE_MAX_HOST_LENGTH ||
    !/^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$/.test(host)
  ) {
    return null;
  }
  return host;
}

function matchesDomainOrParent(
  host: string,
  rules: ReadonlySet<string>,
): boolean {
  let candidate = host;
  while (candidate.includes(".")) {
    if (rules.has(candidate)) return true;
    candidate = candidate.slice(candidate.indexOf(".") + 1);
  }
  return false;
}

/** True when the domain or one of its parent domains is in the supplied set. */
export function isDisposableDomain(
  domain: string,
  rules: ReadonlySet<string>,
): boolean {
  const host = normalizeDomain(domain);
  if (!host) return false;
  return matchesDomainOrParent(host, rules);
}

/** Parse the optional comma-separated private DISPOSABLE_EXTRA configuration. */
export function parseExtraDisposableDomains(extra?: string): Set<string> {
  if (!extra) return new Set();
  return new Set(
    extra
      .split(",")
      .map((entry) => normalizeDomain(entry))
      .filter(Boolean),
  );
}

/** Match against the stored snapshot and the optional private extra config. */
export function isDisposableDomainWithExtra(
  domain: string,
  rules: ReadonlySet<string> | null,
  extra?: string,
): boolean {
  const host = normalizeDomain(domain);
  if (!host) return false;
  if (rules && matchesDomainOrParent(host, rules)) return true;
  if (!extra) return false;
  return matchesDomainOrParent(host, parseExtraDisposableDomains(extra));
}

export type ParsedDisposableSnapshot = {
  domains: string;
  count: number;
  skipped: number;
};

export type DisposableSnapshotParseOptions = {
  maxBytes?: number;
  maxDomains?: number;
  minDomains?: number;
  previousCount?: number;
};

/** Validate and normalize a fetched disposable-domain list. */
export function parseDisposableSnapshot(
  source: string,
  options: DisposableSnapshotParseOptions = {},
): ParsedDisposableSnapshot {
  const maxBytes = options.maxBytes ?? DISPOSABLE_MAX_BYTES;
  const maxDomains = options.maxDomains ?? DISPOSABLE_MAX_DOMAINS;
  const minDomains = options.minDomains ?? DISPOSABLE_MIN_DOMAINS;
  const previousCount = options.previousCount;

  if (utf8ByteLength(source) > maxBytes) {
    throw new DisposableSnapshotError(
      `disposable snapshot exceeds ${maxBytes} bytes`,
    );
  }

  const domains: string[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) {
      continue;
    }
    const host = normalizeSnapshotHost(trimmed);
    if (!host) {
      throw new DisposableSnapshotError(
        `invalid disposable-domain entry on line ${index + 1}`,
      );
    }
    if (seen.has(host)) {
      skipped += 1;
      continue;
    }
    seen.add(host);
    domains.push(host);
  }

  if (domains.length < minDomains) {
    throw new DisposableSnapshotError(
      `disposable snapshot has ${domains.length} entries, below ${minDomains}`,
    );
  }
  if (domains.length > maxDomains) {
    throw new DisposableSnapshotError(
      `disposable snapshot has ${domains.length} entries, exceeding ${maxDomains}`,
    );
  }
  if (
    typeof previousCount === "number" &&
    previousCount > 0 &&
    domains.length < previousCount * (1 - DISPOSABLE_MAX_REMOVAL_RATIO)
  ) {
    throw new DisposableSnapshotError(
      `disposable snapshot removed too many entries (${domains.length} of ${previousCount})`,
    );
  }

  domains.sort();
  const text = domains.join("\n");
  if (utf8ByteLength(text) > maxBytes) {
    throw new DisposableSnapshotError(
      `normalized disposable snapshot exceeds ${maxBytes} bytes`,
    );
  }
  return { domains: text, count: domains.length, skipped };
}

/** Restore a validated Set from the normalized text persisted in the DO. */
export function parseStoredDisposableSnapshot(
  value: unknown,
): Set<string> | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const lines = value.split("\n");
  const domains = new Set<string>();
  for (const line of lines) {
    const host = normalizeSnapshotHost(line);
    if (!host || host !== line) return null;
    domains.add(host);
  }
  if (domains.size === 0 || domains.size > DISPOSABLE_MAX_DOMAINS) return null;
  return domains;
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new DisposableSnapshotError(
      `disposable snapshot response exceeds ${maxBytes} bytes`,
    );
  }
  if (!response.body) {
    const text = await response.text();
    if (utf8ByteLength(text) > maxBytes) {
      throw new DisposableSnapshotError(
        `disposable snapshot response exceeds ${maxBytes} bytes`,
      );
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // The size failure is what matters; cancellation is best effort.
      }
      throw new DisposableSnapshotError(
        `disposable snapshot response exceeds ${maxBytes} bytes`,
      );
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export type DisposableSnapshotFetchOptions = {
  fetchImpl?: typeof fetch;
  sourceUrl?: string;
  timeoutMs?: number;
  attempts?: number;
  retryDelayMs?: number;
  maxBytes?: number;
  maxDomains?: number;
  minDomains?: number;
  previousCount?: number;
};

/** Fetch, validate and normalize the source with bounded time and retries. */
export async function fetchDisposableSnapshot(
  options: DisposableSnapshotFetchOptions = {},
): Promise<ParsedDisposableSnapshot> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sourceUrl = options.sourceUrl ?? DISPOSABLE_SOURCE_URL;
  const timeoutMs = Math.max(
    1,
    options.timeoutMs ?? DISPOSABLE_FETCH_TIMEOUT_MS,
  );
  const attempts = Math.max(1, options.attempts ?? DISPOSABLE_FETCH_ATTEMPTS);
  const retryDelayMs = Math.max(
    0,
    options.retryDelayMs ?? DISPOSABLE_RETRY_DELAY_MS,
  );
  const maxBytes = options.maxBytes ?? DISPOSABLE_MAX_BYTES;
  let lastError: unknown = new DisposableSnapshotError(
    "disposable snapshot fetch failed",
  );

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const attemptPromise = (async () => {
        const response = await fetchImpl(sourceUrl, {
          headers: { accept: "text/plain" },
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new DisposableSnapshotError(
            `disposable snapshot source returned HTTP ${response.status}`,
          );
        }
        const text = await readBoundedResponseText(response, maxBytes);
        return parseDisposableSnapshot(text, {
          maxBytes,
          ...(options.maxDomains !== undefined
            ? { maxDomains: options.maxDomains }
            : {}),
          ...(options.minDomains !== undefined
            ? { minDomains: options.minDomains }
            : {}),
          ...(options.previousCount !== undefined
            ? { previousCount: options.previousCount }
            : {}),
        });
      })();
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new DisposableSnapshotError("disposable snapshot fetch timed out"),
          );
        }, timeoutMs);
      });
      return await Promise.race([attemptPromise, timeoutPromise]);
    } catch (error) {
      lastError = controller.signal.aborted
        ? new DisposableSnapshotError("disposable snapshot fetch timed out")
        : error;
      if (attempt < attempts && retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new DisposableSnapshotError(String(lastError));
}
