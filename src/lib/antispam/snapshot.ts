// Persistent disposable-email snapshot lifecycle for the ContactState Durable
// Object. Storage and refresh behavior are isolated from contact delivery.
import {
  DISPOSABLE_REFRESH_INTERVAL_MS,
  DISPOSABLE_RETRY_INTERVAL_MS,
  DISPOSABLE_SOURCE_URL,
  fetchDisposableSnapshot,
  isDisposableDomainWithExtra,
  parseStoredDisposableSnapshot,
} from "./disposable";

const DISPOSABLE_DOMAINS_KEY = "disposable:domains";
const DISPOSABLE_META_KEY = "disposable:meta";

export type DisposableSnapshotMeta = {
  version: 1;
  source: string;
  count: number;
  updatedAt: number;
  nextRefreshAt: number;
  lastAttemptAt: number;
  lastError: string | null;
};

export type DisposableSnapshotRefreshResult = {
  ok: boolean;
  count: number;
  updatedAt: number | null;
  nextRefreshAt: number;
  error?: string;
};

export type DisposableSnapshotStorage = {
  get(key: string): unknown;
  put(key: string, value: unknown): void;
  delete(key: string): void;
  transaction<T>(callback: () => T): T;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export class DisposableSnapshotStore {
  private cache: Set<string> | null | undefined = undefined;
  private inFlight: Promise<DisposableSnapshotRefreshResult> | null = null;

  constructor(
    private readonly storage: DisposableSnapshotStorage,
    private readonly fetcher: typeof fetchDisposableSnapshot = fetchDisposableSnapshot,
  ) {}

  private readMeta(): DisposableSnapshotMeta | null {
    const record = asRecord(this.storage.get(DISPOSABLE_META_KEY));
    if (!record) return null;
    if (record.version !== undefined && record.version !== 1) return null;
    if (
      typeof record.source !== "string" ||
      typeof record.count !== "number" ||
      !Number.isFinite(record.count) ||
      record.count < 0 ||
      typeof record.updatedAt !== "number" ||
      !Number.isFinite(record.updatedAt) ||
      typeof record.nextRefreshAt !== "number" ||
      !Number.isFinite(record.nextRefreshAt) ||
      typeof record.lastAttemptAt !== "number" ||
      !Number.isFinite(record.lastAttemptAt) ||
      !(record.lastError === null || typeof record.lastError === "string")
    ) {
      return null;
    }
    return {
      version: 1,
      source: record.source,
      count: record.count,
      updatedAt: record.updatedAt,
      nextRefreshAt: record.nextRefreshAt,
      lastAttemptAt: record.lastAttemptAt,
      lastError: record.lastError,
    };
  }

  private loadDomains(): Set<string> | null {
    if (this.cache !== undefined) return this.cache;
    const parsed = parseStoredDisposableSnapshot(
      this.storage.get(DISPOSABLE_DOMAINS_KEY),
    );
    this.cache = parsed;
    return parsed;
  }

  private async performRefresh(
    now: number,
  ): Promise<DisposableSnapshotRefreshResult> {
    const currentSet = this.loadDomains();
    const currentMeta = this.readMeta();
    const previousCount =
      currentSet && currentSet.size > 0 ? currentSet.size : undefined;
    try {
      const parsed = await this.fetcher(
        previousCount !== undefined ? { previousCount } : {},
      );
      const nextRefreshAt = now + DISPOSABLE_REFRESH_INTERVAL_MS;
      const meta: DisposableSnapshotMeta = {
        version: 1,
        source: DISPOSABLE_SOURCE_URL,
        count: parsed.count,
        updatedAt: now,
        nextRefreshAt,
        lastAttemptAt: now,
        lastError: null,
      };
      this.storage.transaction(() => {
        this.storage.put(DISPOSABLE_DOMAINS_KEY, parsed.domains);
        this.storage.put(DISPOSABLE_META_KEY, meta);
      });
      this.cache = new Set(parsed.domains.split("\n"));
      return {
        ok: true,
        count: parsed.count,
        updatedAt: now,
        nextRefreshAt,
      };
    } catch (error) {
      const errorMessage = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 300);
      const nextRefreshAt = now + DISPOSABLE_RETRY_INTERVAL_MS;
      const preservedSet =
        currentSet && currentSet.size > 0 ? currentSet : null;
      const preservedMeta: DisposableSnapshotMeta | null =
        preservedSet && currentMeta && currentMeta.count === preservedSet.size
          ? currentMeta
          : preservedSet
            ? {
                version: 1,
                source: DISPOSABLE_SOURCE_URL,
                count: preservedSet.size,
                updatedAt: now,
                nextRefreshAt,
                lastAttemptAt: now,
                lastError: null,
              }
            : null;
      this.storage.transaction(() => {
        if (preservedMeta) {
          this.storage.put(DISPOSABLE_META_KEY, {
            ...preservedMeta,
            lastAttemptAt: now,
            lastError: errorMessage,
            nextRefreshAt,
          });
          return;
        }
        this.storage.delete(DISPOSABLE_DOMAINS_KEY);
        this.storage.put(DISPOSABLE_META_KEY, {
          version: 1,
          source: DISPOSABLE_SOURCE_URL,
          count: 0,
          updatedAt: 0,
          nextRefreshAt,
          lastAttemptAt: now,
          lastError: errorMessage,
        } satisfies DisposableSnapshotMeta);
      });
      this.cache = preservedSet;
      console.error(
        `[contact-state] disposable snapshot refresh failed: ${errorMessage}`,
      );
      return {
        ok: false,
        count: preservedSet?.size ?? 0,
        updatedAt:
          preservedMeta && preservedMeta.updatedAt > 0
            ? preservedMeta.updatedAt
            : null,
        nextRefreshAt,
        error: errorMessage,
      };
    }
  }

  /** Force a refresh, sharing an already-running refresh in this instance. */
  async refresh(now: number): Promise<DisposableSnapshotRefreshResult> {
    if (this.inFlight) return this.inFlight;
    const promise = this.performRefresh(now);
    this.inFlight = promise;
    try {
      return await promise;
    } finally {
      if (this.inFlight === promise) this.inFlight = null;
    }
  }

  /** Return the current Set, refreshing when due or when no valid one exists. */
  async ensure(now: number): Promise<Set<string> | null> {
    const set = this.loadDomains();
    const meta = this.readMeta();
    const hasSnapshot = set !== null && set.size > 0;
    if (
      hasSnapshot &&
      meta &&
      meta.count === set.size &&
      now < meta.nextRefreshAt
    ) {
      return set;
    }
    // A failed initial provisioning waits for its 24-hour retry instead of
    // fetching on every submission while no valid snapshot exists.
    if (!hasSnapshot && meta && meta.count === 0 && now < meta.nextRefreshAt) {
      return null;
    }
    await this.refresh(now);
    return this.loadDomains();
  }

  /** Match a domain against the stored snapshot and optional private extras. */
  async matches(
    domain: string,
    extra: string | undefined,
    now: number,
  ): Promise<boolean> {
    const set = await this.ensure(now);
    return isDisposableDomainWithExtra(domain, set, extra);
  }

  /** Next scheduled refresh time for alarm scheduling, if metadata exists. */
  nextRefreshAt(): number | null {
    return this.readMeta()?.nextRefreshAt ?? null;
  }
}
