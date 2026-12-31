import { ContactState } from "../../src/lib/contact/state";
import type {
  ContactStateRpc,
  ContactStateAcceptance,
  ContactStateJobInput,
  ContactStateOutboxInput,
} from "../../src/lib/contact/runtime";

export type FakeContactState = {
  state: ContactState;
  alarmAt: () => number | null;
  kv: Map<string, unknown>;
  env: Record<string, string>;
  binding: {
    idFromName(name: string): string;
    get(id: unknown): ContactStateRpc;
  };
};

function clone<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

export function createFakeContactState(
  env: Record<string, string>,
  options: { seedDisposableSnapshot?: boolean } = {},
): FakeContactState {
  const kvMap = new Map<string, unknown>();
  if (options.seedDisposableSnapshot !== false) {
    const now = Date.now();
    kvMap.set("disposable:domains", "mailinator.com\nmaildrop.cc");
    kvMap.set("disposable:meta", {
      version: 1,
      source: "https://example.invalid/test-snapshot",
      count: 2,
      updatedAt: now,
      nextRefreshAt: now + 365 * 24 * 60 * 60 * 1_000,
      lastAttemptAt: now,
      lastError: null,
    });
  }
  const kv = {
    get<T = unknown>(key: string): T | undefined {
      return clone(kvMap.get(key)) as T | undefined;
    },
    list<T = unknown>(options?: { prefix?: string }): Iterable<[string, T]> {
      const prefix = options?.prefix ?? "";
      const entries: Array<[string, T]> = [];
      for (const [key, value] of kvMap) {
        if (!prefix || key.startsWith(prefix))
          entries.push([key, clone(value) as T]);
      }
      return entries;
    },
    put<T>(key: string, value: T): void {
      kvMap.set(key, clone(value));
    },
    delete(key: string): boolean {
      return kvMap.delete(key);
    },
  };

  let alarm: number | null = null;
  const storage = {
    kv,
    transactionSync<T>(callback: () => T): T {
      return callback();
    },
    setAlarm(at: number): Promise<void> {
      alarm = at;
      return Promise.resolve();
    },
    deleteAlarm(): Promise<void> {
      alarm = null;
      return Promise.resolve();
    },
    getAlarm(): Promise<number | null> {
      return Promise.resolve(alarm);
    },
  };

  const state = new ContactState({ storage } as never, { ...env } as never);
  const rpc: ContactStateRpc = {
    admitAttempt: (key: string, disposableDomain?: string) =>
      state.admitAttempt(key, disposableDomain),
    refreshDisposableDomains: () => state.refreshDisposableDomains(),
    reserveSubmission: (
      key: string,
      fingerprint: string,
      submissionId?: string,
    ) => state.reserveSubmission(key, fingerprint, submissionId),
    releaseSubmission: (submissionId: string, leaseToken?: string) =>
      state.releaseSubmission(submissionId, leaseToken),
    acceptSubmission: (input: ContactStateAcceptance) =>
      state.acceptSubmission(input),
    acceptSubmissionWithJobs: (input: ContactStateOutboxInput) =>
      state.acceptSubmissionWithJobs(input),
    deliverOutboxNow: (submissionId: string) =>
      state.deliverOutboxNow(submissionId),
    enqueueJob: (input: ContactStateJobInput) => state.enqueueJob(input),
  };
  const binding = {
    idFromName(name: string): string {
      return name;
    },
    get(): ContactStateRpc {
      return rpc;
    },
  };
  return {
    state,
    alarmAt: () => alarm,
    kv: kvMap,
    env: { ...env },
    binding,
  };
}
