// Real workerd/Miniflare Durable Object integration tests. The regular
// state.test.ts suite uses an in-memory shim; these tests exercise actual
// SQLite-backed Durable Object storage, transactionSync, alarms and the
// compiled contact route against a synthetic outbound service.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildContactStateExport } from "../../scripts/contact/export-state.mjs";
import {
  DISPOSABLE_REFRESH_INTERVAL_MS,
  DISPOSABLE_RETRY_INTERVAL_MS,
  DISPOSABLE_SOURCE_URL,
} from "../../src/lib/antispam/disposable";

const root = process.cwd();
const repoRequire = createRequire(path.join(root, "package.json"));
const miniflareModule = createRequire(repoRequire.resolve("wrangler"))(
  "miniflare",
) as {
  Miniflare: new (options: unknown) => MiniflareInstance;
  convertV4MiniflareOptions: (options: unknown) => unknown;
};

type MiniflareInstance = {
  dispatchFetch(input: string, init?: RequestInit): Promise<Response>;
  dispose(): Promise<void>;
};

type OutboundCall = {
  url: string;
  account: string | null;
  idempotencyKey: string | null;
  bodyKeys: string[];
  text: string;
};

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
};

type AutoReplyHold = {
  started: () => void;
  released: Promise<void>;
};

type ReserveResult =
  | { status: "allowed"; leaseToken?: string }
  | { status: "in_progress"; retryAfter: number }
  | { status: "accepted" }
  | { status: "duplicate"; retryAfter: number }
  | { status: "limited"; retryAfter: number };

let outboundCalls: OutboundCall[] = [];
let digestPayloads: string[] = [];
let relayMode: "ok" | "fail" = "ok";
let autoReplyHold: AutoReplyHold | null = null;
let notificationHold: AutoReplyHold | null = null;
let simulateLostRelayAck = false;
let simulatedSent = new Map<string, string>();
let simulatedSends = new Map<string, number>();
let disposableFetchCount = 0;
let disposableFetchMode: "ok" | "http500" | "invalid" = "ok";
let disposableFetchBody: string | null = null;

function syntheticDisposableSnapshot(count = 120): string {
  return [
    "mailinator.com",
    ...Array.from(
      { length: count },
      (_, index) => `synthetic-${index}.example`,
    ),
  ].join("\n");
}

function deferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function outboundService(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.href === DISPOSABLE_SOURCE_URL) {
    disposableFetchCount += 1;
    if (disposableFetchMode === "http500") {
      return new Response("snapshot source unavailable", { status: 500 });
    }
    if (disposableFetchMode === "invalid") {
      return new Response("not a valid domain", { status: 200 });
    }
    return new Response(disposableFetchBody ?? syntheticDisposableSnapshot(), {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
  }
  if (
    url.hostname === "challenges.cloudflare.com" &&
    url.pathname === "/turnstile/v0/siteverify"
  ) {
    return Response.json({
      success: true,
      action: "contact",
      hostname: "amanssur.com",
    });
  }
  if (url.hostname === "hooks.example.test") {
    let text: string;
    try {
      const data = (await request.json()) as { text?: unknown };
      text = typeof data.text === "string" ? data.text : "";
    } catch {
      text = "";
    }
    outboundCalls.push({
      url: url.href,
      account: null,
      idempotencyKey: null,
      bodyKeys: [],
      text,
    });
    if (url.pathname === "/digest") digestPayloads.push(text);
    return new Response("ok", { status: 200 });
  }
  if (
    url.hostname === "relay.example.test" &&
    url.pathname === "/sendmail.php"
  ) {
    const body = (await request.json()) as Record<string, unknown>;
    const account =
      typeof body.smtpAccount === "string" ? body.smtpAccount : null;
    outboundCalls.push({
      url: url.href,
      account,
      idempotencyKey: request.headers.get("idempotency-key"),
      bodyKeys: Object.keys(body),
      text: "",
    });
    if (simulateLostRelayAck) {
      const key = request.headers.get("idempotency-key");
      assert.ok(key);
      const payload = JSON.stringify(body);
      if (simulatedSent.has(key)) {
        assert.equal(
          simulatedSent.get(key),
          payload,
          "retry changes relay payload",
        );
        return new Response("OK", { status: 200 });
      }
      simulatedSent.set(key, payload);
      simulatedSends.set(key, (simulatedSends.get(key) ?? 0) + 1);
      return new Response("simulated lost acknowledgement after send", {
        status: 502,
      });
    }
    if (account === "form" && notificationHold) {
      const hold = notificationHold;
      hold.started();
      await hold.released;
    }
    if (account === "autoreply" && autoReplyHold) {
      const hold = autoReplyHold;
      hold.started();
      await hold.released;
    }
    return relayMode === "fail"
      ? new Response("relay down", { status: 500 })
      : new Response("OK", { status: 200 });
  }
  throw new Error(`Unstubbed outbound request: ${url.href}`);
}

async function buildWorker(dir: string): Promise<string> {
  const entryPath = path.join(dir, "real-do-entry.ts");
  const outfile = path.join(dir, "real-do-worker.mjs");
  const routePath = path.join(root, "src/pages/api/contact.ts");
  const statePath = path.join(root, "src/lib/contact/state.ts");
  const source = `
import { POST as contactPOST } from ${JSON.stringify(routePath)};
import { ContactState as BaseContactState } from ${JSON.stringify(statePath)};

export class ContactState extends BaseContactState {
  failMidAccept = false;

  async acceptSubmissionWithJobs(input) {
    const fail = this.ctx.storage.kv.get("test:failAccept");
    if (fail === 1 || fail === true) {
      this.ctx.storage.kv.put("test:failAccept", false);
      throw new Error("synthetic outbox acceptance persistence failure");
    }
    const mid = this.ctx.storage.kv.get("test:failMidAccept");
    const ack = this.ctx.storage.kv.get("test:loseAcceptAck");
    const waitForAlarmClaim = this.ctx.storage.kv.get("test:waitForAlarmClaim");
    this.failMidAccept = Boolean(mid);
    if (mid) this.ctx.storage.kv.delete("test:failMidAccept");
    if (ack) this.ctx.storage.kv.delete("test:loseAcceptAck");
    try {
      const result = await super.acceptSubmissionWithJobs(input);
      if (ack) throw new Error("synthetic lost DO acceptance acknowledgement");
      if (waitForAlarmClaim) {
        this.ctx.storage.kv.delete("test:waitForAlarmClaim");
        // Test-only delay at the acceptance RPC handoff; the alarm can claim
        // the accepted jobs before the route's immediate delivery pass.
        for (let n = 0; n < 100; n++) {
          const jobs = [...this.ctx.storage.kv.list({ prefix: "job:" })].map(
            ([, value]) => value,
          );
          if (
            jobs.some(
              (job) =>
                job.submissionId === input.acceptance.submissionId &&
                job.state === "sending",
            )
          ) {
            return result;
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error("alarm did not claim job within test deadline");
      }
      return result;
    } finally {
      this.failMidAccept = false;
    }
  }

  storePendingJobLocked(job, submissionId, now) {
    const id = super.storePendingJobLocked(job, submissionId, now);
    if (this.failMidAccept) {
      throw new Error("synthetic failure after first outbox job write");
    }
    return id;
  }

  async runAlarm() {
    await this.alarm();
  }

  async seed(entries) {
    this.ctx.storage.transactionSync(() => {
      for (const [key, value] of entries) {
        this.ctx.storage.kv.put(key, value);
      }
    });
  }

  async readKv(prefix = "") {
    return [...this.ctx.storage.kv.list({ prefix })];
  }

  async setKv(key, value) {
    this.ctx.storage.kv.put(key, value);
  }

  async alarmAt() {
    return await this.ctx.storage.getAlarm();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/contact") {
      return contactPOST({
        request,
        clientAddress: request.headers.get("x-test-ip") ?? "203.0.113.200",
      });
    }
    if (url.pathname.startsWith("/__rpc/")) {
      const action = url.pathname.slice("/__rpc/".length);
      const stub = env.CONTACT_STATE.get(env.CONTACT_STATE.idFromName("global"));
      const body = request.method === "POST" ? await request.json() : {};
      switch (action) {
        case "reserve":
          return Response.json(
            await stub.reserveSubmission(
              body.key,
              body.fingerprint,
              body.submissionId,
            ),
          );
        case "admit-attempt":
          return Response.json(await stub.admitAttempt(body.key, body.domain));
        case "refresh-disposable":
          return Response.json(await stub.refreshDisposableDomains());
        case "release":
          await stub.releaseSubmission(body.submissionId, body.leaseToken);
          return Response.json({ ok: true });
        case "accept":
          return Response.json(await stub.acceptSubmission(body));
        case "enqueue":
          return Response.json(await stub.enqueueJob(body));
        case "run-alarm":
          await stub.runAlarm();
          return Response.json({ ok: true });
        case "seed":
          await stub.seed(body.entries);
          return Response.json({ ok: true });
        case "read-kv":
          return Response.json(await stub.readKv(body.prefix ?? ""));
        case "set-kv":
          await stub.setKv(body.key, body.value);
          return Response.json({ ok: true });
        case "alarm-at":
          return Response.json({ at: await stub.alarmAt() });
        default:
          return new Response("unknown rpc", { status: 404 });
      }
    }
    return new Response("not found", { status: 404 });
  },
};
`;
  await writeFile(entryPath, source);
  const esbuild = (await import(
    pathToFileURL(repoRequire.resolve("esbuild")).href
  )) as { build: (options: Record<string, unknown>) => Promise<void> };
  await esbuild.build({
    entryPoints: [entryPath],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    external: ["cloudflare:workers"],
    tsconfig: path.join(root, "tsconfig.json"),
    define: {
      "import.meta.env.PROD": "true",
      "import.meta.env.SITE": JSON.stringify("http://127.0.0.1:4321"),
    },
    logLevel: "silent",
  });
  return outfile;
}

async function startWorker(
  dir: string,
  workerFile: string,
  persistence: string,
): Promise<MiniflareInstance> {
  await mkdir(persistence, { recursive: true });
  const options = miniflareModule.convertV4MiniflareOptions({
    cf: false,
    inspectorPort: undefined,
    resourcePersistencePath: persistence,
    workers: [
      {
        name: "amanssur-contact-real-test",
        compatibilityDate: "2025-10-01",
        modulesRoot: dir,
        modules: [{ type: "ESModule", path: workerFile }],
        durableObjects: {
          CONTACT_STATE: { className: "ContactState", useSQLite: true },
        },
        outboundService,
        bindings: {
          TURNSTILE_SECRET: "synthetic-secret",
          SLACK_WEBHOOK_URL: "https://hooks.example.test/slack",
          SLACK_DIGEST_WEBHOOK_URL: "https://hooks.example.test/digest",
          STELLAR_RELAY_URL: "https://relay.example.test/sendmail.php",
          STELLAR_RELAY_TOKEN: "synthetic-token",
          STELLAR_HMAC_SECRET: "synthetic-hmac",
          MAIL_TO: "owner@example.org",
          MAIL_FROM_AUTOREPLY: "autoreply@example.org",
        },
      },
    ],
  });
  return new miniflareModule.Miniflare(options);
}

async function rpc<T = unknown>(
  instance: MiniflareInstance,
  action: string,
  body: unknown = {},
): Promise<T> {
  const response = await instance.dispatchFetch(
    `https://worker.test/__rpc/${action}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return JSON.parse(text) as T;
}

async function readKv(
  instance: MiniflareInstance,
  prefix = "",
): Promise<Array<[string, unknown]>> {
  return rpc<Array<[string, unknown]>>(instance, "read-kv", { prefix });
}

async function seed(
  instance: MiniflareInstance,
  entries: Array<[string, unknown]>,
): Promise<void> {
  await rpc(instance, "seed", { entries });
}

function digestRecord(subject: string): Record<string, unknown> {
  return {
    ts: "2026-12-18T00:00:00.000Z",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    reason: "Collaboration",
    subject,
    message: "Synthetic integration message.",
    lang: "en",
  };
}

function contactBody(overrides: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    phone: "",
    company: "",
    website: "",
    message: "Synthetic real Durable Object integration message.",
    reason: "collaboration",
    lang: "en",
    consent: "on",
    contactGuard: "",
    "cf-turnstile-response": "synthetic-token",
    submissionId: "real-do-submission-1",
    ...overrides,
  });
}

function postRoute(
  instance: MiniflareInstance,
  ip: string,
  overrides: Record<string, string> = {},
): Promise<Response> {
  return instance.dispatchFetch("https://amanssur.com/api/contact", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      origin: "https://amanssur.com",
      "x-test-ip": ip,
    },
    body: contactBody(overrides),
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

let workDir = "";
let workerFile = "";
let sharedPersistence = "";
let sharedInstance: MiniflareInstance;

before(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "amanssur-real-do-"));
  sharedPersistence = path.join(workDir, "shared-state");
  workerFile = await buildWorker(workDir);
  sharedInstance = await startWorker(workDir, workerFile, sharedPersistence);
});

after(async () => {
  await sharedInstance.dispose();
  await rm(workDir, { recursive: true, force: true });
});

beforeEach(() => {
  outboundCalls = [];
  digestPayloads = [];
  relayMode = "ok";
  autoReplyHold = null;
  notificationHold = null;
  simulateLostRelayAck = false;
  simulatedSent = new Map();
  simulatedSends = new Map();
  disposableFetchCount = 0;
  disposableFetchMode = "ok";
  disposableFetchBody = null;
});

test("real Durable Object serializes concurrent reservations and accepted quota", async () => {
  const key = "real-concurrency-key";
  const fingerprint = "real-concurrency-fingerprint";
  const submissionId = "real-concurrency-1";
  const results = await Promise.all([
    rpc<ReserveResult>(sharedInstance, "reserve", {
      key,
      fingerprint,
      submissionId,
    }),
    rpc<ReserveResult>(sharedInstance, "reserve", {
      key,
      fingerprint,
      submissionId,
    }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [
    "allowed",
    "in_progress",
  ]);
  const winner = results.find(
    (result): result is { status: "allowed"; leaseToken?: string } =>
      result.status === "allowed",
  );
  assert.ok(winner?.leaseToken);
  const accepted = await rpc<{ accepted: boolean }>(sharedInstance, "accept", {
    submissionId,
    key,
    fingerprint,
    digest: digestRecord("Concurrent reservation"),
    leaseToken: winner.leaseToken,
  });
  assert.equal(accepted.accepted, true);
  assert.deepEqual(
    await rpc<ReserveResult>(sharedInstance, "reserve", {
      key,
      fingerprint,
      submissionId,
    }),
    { status: "accepted" },
  );

  const quotaNow = Date.now();
  await seed(sharedInstance, [
    [
      "accepted:real-quota-key",
      [quotaNow - 30_000, quotaNow - 20_000, quotaNow - 10_000],
    ],
  ]);
  const quota = await Promise.all(
    [0, 1, 2, 3].map((index) =>
      rpc<{ accepted: boolean }>(sharedInstance, "accept", {
        submissionId: `real-quota-${index}`,
        key: "real-quota-key",
        fingerprint: `real-quota-fp-${index}`,
        digest: digestRecord(`Quota ${index}`),
      }),
    ),
  );
  assert.equal(quota.filter((result) => result.accepted).length, 0);
  const stored = await readKv(sharedInstance, `submission:${submissionId}`);
  assert.equal(stored.length, 1);
  assert.equal((stored[0]?.[1] as { id?: string }).id, submissionId);
});

test("real Durable Object route blocks overlapping retries and acceptance failures", async () => {
  const started = deferred();
  const released = deferred();
  autoReplyHold = {
    started: () => started.resolve(),
    released: released.promise,
  };
  const submissionId = "real-overlap-1";
  const ip = "203.0.113.201";
  const first = postRoute(sharedInstance, ip, {
    submissionId,
    email: "overlap@example.org",
    message: "Synthetic overlapping same-id retry message.",
  });
  try {
    await started.promise;
    const retry = await postRoute(sharedInstance, ip, {
      submissionId,
      email: "overlap@example.org",
      message: "Synthetic overlapping same-id retry message.",
    });
    assert.equal(retry.status, 200);
    assert.equal(
      outboundCalls.filter((call) => call.account !== null).length,
      2,
    );
  } finally {
    released.resolve();
  }
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);
  const relayCalls = outboundCalls.filter((call) => call.account !== null);
  assert.deepEqual(relayCalls.map((call) => call.idempotencyKey).sort(), [
    `${submissionId}:autoreply`,
    `${submissionId}:notification`,
  ]);
  assert.ok(
    relayCalls.every((call) => !call.bodyKeys.includes("submissionId")),
  );

  outboundCalls = [];
  autoReplyHold = null;
  await rpc(sharedInstance, "set-kv", {
    key: "test:failAccept",
    value: 1,
  });
  const failId = "real-accept-fail-1";
  const failIp = "203.0.113.202";
  const failOverrides = {
    submissionId: failId,
    email: "accept-fail@example.org",
    message: "Synthetic acceptance failure message.",
  };
  let response = await postRoute(sharedInstance, failIp, failOverrides);
  assert.equal(response.status, 502);
  assert.equal(outboundCalls.filter((call) => call.account !== null).length, 0);
  response = await postRoute(sharedInstance, failIp, failOverrides);
  assert.equal(response.status, 429);
  assert.equal(outboundCalls.filter((call) => call.account !== null).length, 0);
  assert.equal(
    (await readKv(sharedInstance, `submission:${failId}`)).length,
    0,
  );
  assert.equal(
    (await readKv(sharedInstance, `reservation:${failId}`)).length,
    0,
  );
});

test("real Durable Object handles interrupted retry leases, retention and cleanup", async () => {
  const now = Date.now();
  const relay = {
    smtpAccount: "form",
    to: "owner@example.org",
    from: "Ada Lovelace",
    replyTo: "ada@example.org",
    subject: "Stored job",
    text: "text",
    html: "<p>text</p>",
  };
  await seed(sharedInstance, [
    [
      "job:real-expired-1",
      {
        id: "real-expired-1",
        kind: "notification",
        relay,
        submissionId: "real-job-sub-1",
        attempts: 1,
        state: "sending",
        nextAttemptAt: now - 60_000,
        createdAt: now - 120_000,
        leaseToken: "stale",
        leaseUntil: now - 1_000,
      },
    ],
    [
      "job:real-active-1",
      {
        id: "real-active-1",
        kind: "notification",
        relay,
        submissionId: "real-job-sub-2",
        attempts: 0,
        state: "sending",
        nextAttemptAt: now + 60_000,
        createdAt: now,
        leaseToken: "active",
        leaseUntil: now + 60_000,
      },
    ],
    [
      "submission:real-old-posted",
      {
        id: "real-old-posted",
        acceptedAt: now - 200 * DAY_MS,
        digest: null,
        digestPostedAt: now - 100 * DAY_MS,
      },
    ],
    [
      "submission:real-old-open",
      {
        id: "real-old-open",
        acceptedAt: now - 200 * DAY_MS,
        digest: digestRecord("Old pending"),
        digestPostedAt: null,
      },
    ],
    [
      "submission:real-keep",
      {
        id: "real-keep",
        acceptedAt: now - 10 * DAY_MS,
        digest: null,
        digestPostedAt: now - 10 * DAY_MS,
      },
    ],
    [
      "reservation:real-expired-res",
      {
        id: "real-expired-res",
        leaseToken: "old",
        leaseUntil: now - 1_000,
        createdAt: now - 200_000,
      },
    ],
    [
      "reservation:real-active-res",
      {
        id: "real-active-res",
        leaseToken: "active",
        leaseUntil: now + 60_000,
        createdAt: now,
      },
    ],
    ["meta:lastCleanupAt", 0],
    ["meta:nextDigestAt", now + DAY_MS],
  ]);

  await rpc(sharedInstance, "run-alarm");
  const relayCalls = outboundCalls.filter((call) => call.account !== null);
  assert.ok(
    relayCalls.some(
      (call) => call.idempotencyKey === "real-job-sub-1:notification",
    ),
  );
  assert.equal((await readKv(sharedInstance, "job:real-expired-1")).length, 0);
  assert.equal((await readKv(sharedInstance, "job:real-active-1")).length, 1);
  assert.equal(
    (await readKv(sharedInstance, "submission:real-old-posted")).length,
    0,
  );
  assert.equal(
    (await readKv(sharedInstance, "submission:real-old-open")).length,
    0,
  );
  assert.equal(
    (await readKv(sharedInstance, "submission:real-keep")).length,
    1,
  );
  assert.equal(
    (await readKv(sharedInstance, "reservation:real-expired-res")).length,
    0,
  );
  assert.equal(
    (await readKv(sharedInstance, "reservation:real-active-res")).length,
    1,
  );
  const alarm = await rpc<{ at: number | null }>(sharedInstance, "alarm-at");
  assert.ok(typeof alarm.at === "number" && alarm.at > now);

  const failJob = {
    id: "real-fail-1",
    kind: "notification",
    relay,
    submissionId: "real-fail-sub-1",
    attempts: 1,
    state: "sending",
    nextAttemptAt: now - 60_000,
    createdAt: now - 120_000,
    leaseToken: "stale-fail",
    leaseUntil: now - 1_000,
  };
  await seed(sharedInstance, [["job:real-fail-1", failJob]]);
  relayMode = "fail";
  await rpc(sharedInstance, "run-alarm");
  let failedJobs = await readKv(sharedInstance, "job:real-fail-1");
  assert.equal(failedJobs.length, 1);
  const failed = failedJobs[0]?.[1] as {
    attempts?: number;
    state?: string;
    nextAttemptAt?: number;
  };
  assert.equal(failed.attempts, 2);
  assert.equal(failed.state, "pending");
  assert.ok((failed.nextAttemptAt ?? 0) > Date.now());

  await seed(sharedInstance, [
    [
      "job:real-fail-1",
      {
        ...failJob,
        ...failed,
        state: "pending",
        nextAttemptAt: Date.now() - 1,
      },
    ],
  ]);
  relayMode = "ok";
  await rpc(sharedInstance, "run-alarm");
  failedJobs = await readKv(sharedInstance, "job:real-fail-1");
  assert.equal(failedJobs.length, 0);
});

test("real Durable Object posts every digest batch and clears pending records", async () => {
  const now = Date.now();
  const labels = Array.from(
    { length: 41 },
    (_, index) => `RealDigest-${String(index).padStart(3, "0")}-end`,
  );
  const entries: Array<[string, unknown]> = [
    ["meta:lastCleanupAt", now],
    ["meta:nextDigestAt", now - 1_000],
  ];
  for (const [index, label] of labels.entries()) {
    entries.push([
      `submission:real-digest-${index}`,
      {
        id: `real-digest-${index}`,
        acceptedAt: now - index,
        digest: digestRecord(label),
        digestPostedAt: null,
      },
    ]);
  }
  await seed(sharedInstance, entries);
  await rpc(sharedInstance, "run-alarm");
  for (let pass = 0; pass < 10; pass += 1) {
    const pending = (await readKv(sharedInstance, "submission:real-digest-"))
      .map(
        ([, value]) =>
          value as { digest?: unknown; digestPostedAt?: number | null },
      )
      .filter(
        (record) => record.digest !== null && record.digestPostedAt === null,
      );
    if (pending.length === 0) break;
    await rpc(sharedInstance, "set-kv", {
      key: "meta:nextDigestAt",
      value: Date.now() - 1_000,
    });
    await rpc(sharedInstance, "run-alarm");
  }
  const pending = (await readKv(sharedInstance, "submission:real-digest-"))
    .map(
      ([, value]) =>
        value as { digest?: unknown; digestPostedAt?: number | null },
    )
    .filter(
      (record) => record.digest !== null && record.digestPostedAt === null,
    );
  assert.equal(pending.length, 0);
  assert.ok(digestPayloads.length > 1);
  assert.ok(digestPayloads.every((text) => Buffer.byteLength(text) <= 9_500));
  for (const label of labels) {
    assert.equal(
      digestPayloads.filter((text) => text.includes(label)).length,
      1,
      label,
    );
  }
});

test("real Durable Object export decodes and restores SQLite state across restart", async () => {
  const restoreBase = await mkdtemp(
    path.join(tmpdir(), "amanssur-real-do-restore-"),
  );
  const originalPersistence = path.join(restoreBase, "original");
  const restoredPersistence = path.join(restoreBase, "restored");
  const submissionId = "real-restore-1";
  let instance = await startWorker(workDir, workerFile, originalPersistence);
  try {
    const accepted = await rpc<{ accepted: boolean }>(instance, "accept", {
      submissionId,
      key: "real-restore-key",
      fingerprint: "real-restore-fp",
      digest: digestRecord("Restored submission"),
    });
    assert.equal(accepted.accepted, true);
  } finally {
    await instance.dispose();
  }

  const sqliteFiles = (
    await readdir(originalPersistence, { recursive: true })
  ).filter((entry) => entry.endsWith(".sqlite"));
  assert.ok(sqliteFiles.length > 0);
  let exported: ReturnType<typeof buildContactStateExport> | undefined;
  let exportRelative = "";
  for (const relative of sqliteFiles) {
    try {
      const report = buildContactStateExport(
        path.join(originalPersistence, relative),
        { source: "synthetic-real-do" },
      );
      if (
        report.submissions.some(
          (record) => record.submissionId === submissionId,
        )
      ) {
        exported = report;
        exportRelative = relative;
      }
    } catch (error) {
      if (!String(error).includes("missing the _cf_KV table")) throw error;
    }
  }
  assert.ok(exported, "expected exported submission in SQLite export");
  assert.equal(exported.totals.submissions, 1);
  assert.equal(exported.submissions[0]?.digest?.subject, "Restored submission");

  await cp(originalPersistence, restoredPersistence, { recursive: true });
  instance = await startWorker(workDir, workerFile, restoredPersistence);
  try {
    const stored = await readKv(instance, `submission:${submissionId}`);
    assert.equal(stored.length, 1);
    assert.equal((stored[0]?.[1] as { id?: string }).id, submissionId);
    const reservation = await rpc<ReserveResult>(instance, "reserve", {
      key: "real-restore-key",
      fingerprint: "real-restore-fp",
      submissionId,
    });
    assert.deepEqual(reservation, { status: "accepted" });
    const report = buildContactStateExport(
      path.join(restoredPersistence, exportRelative),
      { source: "synthetic-real-do-restored" },
    );
    assert.ok(
      report.submissions.some(
        (record) =>
          record.submissionId === submissionId &&
          record.digest?.subject === "Restored submission",
      ),
    );
  } finally {
    await instance.dispose();
    await rm(restoreBase, { recursive: true, force: true });
  }
});

test("local outbox: lost relay acknowledgement and process restart preserve both keys and exact payloads", async () => {
  const persistence = path.join(workDir, "ack-loss-storage");
  const submissionId = "real-ack-loss-1";
  const overrides = {
    submissionId,
    email: "ack-loss@example.org",
    message: "Synthetic lost acknowledgement test.",
  };
  simulateLostRelayAck = true;
  simulatedSent = new Map();
  simulatedSends = new Map();
  let instance = await startWorker(workDir, workerFile, persistence);
  const keys = [submissionId + ":autoreply", submissionId + ":notification"];
  try {
    let response = await postRoute(instance, "203.0.113.222", overrides);
    assert.equal(response.status, 200);
    assert.equal(
      ((await response.json()) as { queued?: boolean }).queued,
      true,
    );
    assert.equal(
      (await readKv(instance, "submission:" + submissionId)).length,
      1,
    );
    let queued = await readKv(instance, "job:");
    assert.equal(queued.length, 2);
    assert.deepEqual([...simulatedSends.keys()].sort(), keys);
    response = await postRoute(instance, "203.0.113.222", overrides);
    assert.equal(response.status, 200);
    assert.equal(outboundCalls.filter((c) => c.account !== null).length, 2);
    await instance.dispose();
    instance = await startWorker(workDir, workerFile, persistence);
    queued = await readKv(instance, "job:");
    assert.equal(queued.length, 2);
    await seed(
      instance,
      queued.map(([key, job]) => [
        key,
        { ...(job as object), nextAttemptAt: Date.now() - 1 },
      ]),
    );
    await rpc(instance, "run-alarm");
    assert.equal((await readKv(instance, "job:")).length, 0);
    assert.equal(
      (await readKv(instance, "submission:" + submissionId)).length,
      1,
    );
    assert.deepEqual([...simulatedSends.values()], [1, 1]);
    assert.deepEqual(
      outboundCalls
        .filter((c) => c.account !== null)
        .map((c) => c.idempotencyKey)
        .sort(),
      [keys[0], keys[0], keys[1], keys[1]],
    );
    console.log(
      "Simulated deduplicating relay: 4 HTTP calls, exactly 2 logical sends; restart restored both jobs.",
    );
  } finally {
    simulateLostRelayAck = false;
    await instance.dispose();
  }
});

test("local outbox: mid-transaction failure rolls back submission, quota, fingerprint and first job", async () => {
  const instance = await startWorker(
    workDir,
    workerFile,
    path.join(workDir, "mid-failure-storage"),
  );
  const submissionId = "real-mid-transaction-1";
  const overrides = {
    submissionId,
    email: "mid-tx@example.org",
    message: "Synthetic transaction rollback test.",
  };
  try {
    await rpc(instance, "set-kv", { key: "test:failMidAccept", value: true });
    const response = await postRoute(instance, "203.0.113.223", overrides);
    assert.equal(response.status, 502);
    for (const prefix of [
      "submission:",
      "job:",
      "accepted:",
      "dup:",
      "reservation:",
    ]) {
      assert.deepEqual(await readKv(instance, prefix), [], prefix);
    }
    assert.equal(outboundCalls.filter((c) => c.account !== null).length, 0);
    // Expire only the attempt/reserve cooldown on the synthetic local state.
    const allRates = await readKv(instance, "rate:");
    await seed(
      instance,
      allRates.map(([key]) => [key, [Date.now() - 120_001]]),
    );
    const retry = await postRoute(instance, "203.0.113.223", overrides);
    assert.equal(retry.status, 200);
    assert.equal(
      (await readKv(instance, "submission:" + submissionId)).length,
      1,
    );
    assert.deepEqual(
      outboundCalls
        .filter((c) => c.account !== null)
        .map((c) => c.idempotencyKey)
        .sort(),
      [submissionId + ":autoreply", submissionId + ":notification"],
    );
  } finally {
    await instance.dispose();
  }
});

test("local outbox: committed acceptance with a lost DO acknowledgement is not reaccepted", async () => {
  const instance = await startWorker(
    workDir,
    workerFile,
    path.join(workDir, "do-ack-loss-storage"),
  );
  const submissionId = "real-do-ack-loss-1";
  const overrides = {
    submissionId,
    email: "do-ack-loss@example.org",
    message: "Synthetic lost acceptance acknowledgement test.",
  };
  try {
    await rpc(instance, "set-kv", { key: "test:loseAcceptAck", value: true });
    let response = await postRoute(instance, "203.0.113.224", overrides);
    assert.equal(response.status, 502);
    assert.equal(
      (await readKv(instance, "submission:" + submissionId)).length,
      1,
    );
    response = await postRoute(instance, "203.0.113.224", overrides);
    assert.equal(response.status, 200);
    await rpc(instance, "run-alarm");
    for (let i = 0; i < 30 && (await readKv(instance, "job:")).length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal((await readKv(instance, "job:")).length, 0);
    assert.equal(
      (await readKv(instance, "submission:" + submissionId)).length,
      1,
    );
    assert.deepEqual(
      outboundCalls
        .filter((c) => c.account !== null)
        .map((c) => c.idempotencyKey)
        .sort(),
      [submissionId + ":autoreply", submissionId + ":notification"],
    );
  } finally {
    await instance.dispose();
  }
});

test("first-attempt alarm claim does not alert when delivery succeeds", async () => {
  const submissionId = "real-alert-race-1";
  const released = deferred();
  const started = deferred();
  notificationHold = { started: started.resolve, released: released.promise };
  await rpc(sharedInstance, "set-kv", {
    key: "test:waitForAlarmClaim",
    value: true,
  });
  const responsePromise = postRoute(sharedInstance, "203.0.113.220", {
    submissionId,
    email: "alarm-race@example.org",
    message: "Synthetic successful mail alarm race test.",
  });
  try {
    const response = await responsePromise;
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, queued: true });
    await started.promise;
    const jobs = (await readKv(sharedInstance, "job:"))
      .map(
        ([, value]) =>
          value as { submissionId?: string; attempts: number; state: string },
      )
      .filter((j) => j.submissionId === submissionId);
    assert.equal(jobs.length, 2);
    assert.ok(jobs.every((j) => j.state === "sending" && j.attempts === 0));
    assert.equal(
      outboundCalls.filter((c) => c.text.includes("[MAIL-QUEUED]")).length,
      0,
    );
  } finally {
    released.resolve();
    notificationHold = null;
  }
  for (let n = 0; n < 100; n++) {
    const jobs = (await readKv(sharedInstance, "job:"))
      .map(([, v]) => v as { submissionId?: string })
      .filter((j) => j.submissionId === submissionId);
    if (jobs.length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const finalJobs = (await readKv(sharedInstance, "job:"))
    .map(([, v]) => v as { submissionId?: string })
    .filter((j) => j.submissionId === submissionId);
  assert.equal(finalJobs.length, 0);
  const calls = outboundCalls.filter((c) =>
    c.idempotencyKey?.startsWith(submissionId + ":"),
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.account).sort(), ["autoreply", "form"]);
  assert.equal(
    outboundCalls.filter((c) => c.text.includes("[MAIL-QUEUED]")).length,
    0,
  );
});

test("alarm reports first real relay failure once per message and retries silently", async () => {
  const submissionId = "real-alert-failure-1";
  const released = deferred();
  const started = deferred();
  notificationHold = { started: started.resolve, released: released.promise };
  relayMode = "fail";
  await rpc(sharedInstance, "set-kv", {
    key: "test:waitForAlarmClaim",
    value: true,
  });
  const responsePromise = postRoute(sharedInstance, "203.0.113.221", {
    submissionId,
    email: "alarm-failure@example.org",
    message: "Synthetic alarm failure notification test.",
  });
  const alerts = () =>
    outboundCalls.filter(
      (c) => c.text.includes("[MAIL-QUEUED]") && c.text.includes(submissionId),
    );
  try {
    const response = await responsePromise;
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, queued: true });
    await started.promise;
    assert.equal(alerts().length, 0);
  } finally {
    released.resolve();
    notificationHold = null;
  }
  for (let n = 0; n < 100 && alerts().length < 2; n++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(alerts().length, 2);
  assert.ok(
    alerts().some((c) =>
      c.text.includes("notification delivery attempt failed"),
    ),
  );
  assert.ok(
    alerts().some((c) => c.text.includes("auto-reply delivery attempt failed")),
  );
  assert.ok(
    alerts().every((c) =>
      c.text.includes("From: Ada Lovelace <alarm-failure@example.org>"),
    ),
  );
  assert.ok(
    alerts().every((c) => c.text.includes("Submission: " + submissionId)),
  );
  assert.ok(alerts().every((c) => c.text.includes("Reason: Collaboration")));
  assert.ok(alerts().every((c) => c.text.includes("Lang: en")));
  assert.ok(
    alerts().every((c) =>
      c.text.includes("Msg: Synthetic alarm failure notification test."),
    ),
  );
  assert.ok(alerts().every((c) => !c.text.includes("IP:")));
  const entries = (await readKv(sharedInstance, "job:")).filter(
    ([, v]) => (v as { submissionId?: string }).submissionId === submissionId,
  );
  assert.equal(entries.length, 2);
  assert.ok(
    entries.every(
      ([, v]) =>
        (v as { attempts: number; state: string }).attempts === 1 &&
        (v as { state: string }).state === "pending",
    ),
  );
  const due = (entries: Array<[string, unknown]>) =>
    entries.map(
      ([key, v]) =>
        [key, { ...(v as object), nextAttemptAt: Date.now() - 1 }] as [
          string,
          unknown,
        ],
    );
  await seed(sharedInstance, due(entries));
  await rpc(sharedInstance, "run-alarm");
  assert.equal(alerts().length, 2);
  const failedAgain = (await readKv(sharedInstance, "job:")).filter(
    ([, v]) => (v as { submissionId?: string }).submissionId === submissionId,
  );
  assert.equal(failedAgain.length, 2);
  assert.ok(
    failedAgain.every(([, v]) => (v as { attempts: number }).attempts === 2),
  );
  relayMode = "ok";
  await seed(sharedInstance, due(failedAgain));
  await rpc(sharedInstance, "run-alarm");
  assert.equal(
    (await readKv(sharedInstance, "job:")).filter(
      ([, v]) => (v as { submissionId?: string }).submissionId === submissionId,
    ).length,
    0,
  );
  assert.equal(alerts().length, 2);
  const calls = outboundCalls.filter((c) =>
    c.idempotencyKey?.startsWith(submissionId + ":"),
  );
  assert.equal(calls.length, 6);
  assert.equal(new Set(calls.map((c) => c.idempotencyKey)).size, 2);
});

type DisposableRefreshResult = {
  ok: boolean;
  count: number;
  updatedAt: number | null;
  nextRefreshAt: number;
  error?: string;
};

type DisposableMeta = {
  version: number;
  source: string;
  count: number;
  updatedAt: number;
  nextRefreshAt: number;
  lastAttemptAt: number;
  lastError: string | null;
};

async function readDisposableMeta(
  instance: MiniflareInstance,
): Promise<DisposableMeta> {
  const entries = await readKv(instance, "disposable:meta");
  assert.equal(entries.length, 1);
  return entries[0]?.[1] as DisposableMeta;
}

test("real Durable Object provisions, refreshes, blocks and restores the disposable snapshot", async () => {
  const persistence = path.join(workDir, "disposable-lifecycle");
  let instance = await startWorker(workDir, workerFile, persistence);
  try {
    const initial = await rpc<DisposableRefreshResult>(
      instance,
      "refresh-disposable",
    );
    assert.equal(initial.ok, true);
    assert.equal(initial.count, 121);
    assert.equal(disposableFetchCount, 1);
    const initialMeta = await readDisposableMeta(instance);
    assert.equal(initialMeta.count, 121);
    assert.equal(initialMeta.source, DISPOSABLE_SOURCE_URL);
    assert.equal(initialMeta.lastError, null);
    assert.equal(
      initialMeta.nextRefreshAt - initialMeta.updatedAt,
      DISPOSABLE_REFRESH_INTERVAL_MS,
    );
    const initialAlarm = await rpc<{ at: number | null }>(instance, "alarm-at");
    assert.equal(initialAlarm.at, initialMeta.nextRefreshAt);

    const blocked = await postRoute(instance, "203.0.113.240", {
      submissionId: "snapshot-block-1",
      email: "person@sub.mailinator.com",
      message: "Synthetic disposable-domain block with stored snapshot.",
    });
    assert.equal(blocked.status, 400);
    assert.equal(disposableFetchCount, 1);
    assert.equal(
      (await readKv(instance, "submission:snapshot-block-1")).length,
      0,
    );

    disposableFetchBody = syntheticDisposableSnapshot(130);
    const refreshed = await rpc<DisposableRefreshResult>(
      instance,
      "refresh-disposable",
    );
    assert.equal(refreshed.ok, true);
    assert.equal(refreshed.count, 131);
    assert.equal(disposableFetchCount, 2);
    const refreshedMeta = await readDisposableMeta(instance);
    assert.equal(refreshedMeta.count, 131);
    assert.equal(refreshedMeta.updatedAt, refreshed.updatedAt);
    assert.equal(
      refreshedMeta.nextRefreshAt - refreshedMeta.updatedAt,
      DISPOSABLE_REFRESH_INTERVAL_MS,
    );
    const storedDomains = (
      await readKv(instance, "disposable:domains")
    )[0]?.[1];
    assert.ok(
      typeof storedDomains === "string" &&
        storedDomains.includes("synthetic-129.example"),
    );

    await instance.dispose();
    instance = await startWorker(workDir, workerFile, persistence);
    disposableFetchCount = 0;
    const blockedAfterRestart = await postRoute(instance, "203.0.113.241", {
      submissionId: "snapshot-block-restart-1",
      email: "person@sub.mailinator.com",
      message: "Synthetic disposable-domain block after restart.",
    });
    assert.equal(blockedAfterRestart.status, 400);
    assert.equal(disposableFetchCount, 0);
    assert.equal(
      (await readKv(instance, "submission:snapshot-block-restart-1")).length,
      0,
    );
  } finally {
    await instance.dispose();
  }
});

test("real Durable Object alarm provisions, preserves on failure, retries and recovers", async () => {
  disposableFetchBody = syntheticDisposableSnapshot(120);
  const persistence = path.join(workDir, "disposable-alarm");
  let instance = await startWorker(workDir, workerFile, persistence);
  try {
    await rpc(instance, "run-alarm");
    assert.equal(disposableFetchCount, 1);
    const initialMeta = await readDisposableMeta(instance);
    assert.equal(initialMeta.count, 121);
    const initialDomains = (
      await readKv(instance, "disposable:domains")
    )[0]?.[1];
    assert.ok(typeof initialDomains === "string");

    disposableFetchMode = "http500";
    await seed(instance, [
      [
        "disposable:meta",
        {
          ...initialMeta,
          nextRefreshAt: Date.now() - 1_000,
        },
      ],
      ["meta:nextDigestAt", Date.now() + 100 * DAY_MS],
    ]);
    await rpc(instance, "run-alarm");
    assert.equal(disposableFetchCount, 4);
    const failedMeta = await readDisposableMeta(instance);
    assert.equal(failedMeta.count, 121);
    assert.match(failedMeta.lastError ?? "", /500/);
    assert.equal(
      failedMeta.nextRefreshAt - failedMeta.lastAttemptAt,
      DISPOSABLE_RETRY_INTERVAL_MS,
    );
    assert.equal(
      (await readKv(instance, "disposable:domains"))[0]?.[1],
      initialDomains,
    );
    const retryAlarm = await rpc<{ at: number | null }>(instance, "alarm-at");
    assert.equal(retryAlarm.at, failedMeta.nextRefreshAt);

    const preserved = await rpc<{
      allowed: boolean;
      disposable?: boolean;
      retryAfter?: number;
    }>(instance, "admit-attempt", {
      key: "snapshot-preserved-check",
      domain: "mailinator.com",
    });
    assert.deepEqual(preserved, { allowed: false, disposable: true });
    assert.equal(disposableFetchCount, 4);

    disposableFetchMode = "ok";
    await seed(instance, [
      [
        "disposable:meta",
        {
          ...failedMeta,
          nextRefreshAt: Date.now() - 1_000,
        },
      ],
    ]);
    await rpc(instance, "run-alarm");
    assert.equal(disposableFetchCount, 5);
    const recoveredMeta = await readDisposableMeta(instance);
    assert.equal(recoveredMeta.count, 121);
    assert.equal(recoveredMeta.lastError, null);
    assert.equal(
      recoveredMeta.nextRefreshAt - recoveredMeta.updatedAt,
      DISPOSABLE_REFRESH_INTERVAL_MS,
    );

    await rpc(instance, "set-kv", {
      key: "disposable:domains",
      value: "not a valid stored snapshot",
    });
    await instance.dispose();
    instance = await startWorker(workDir, workerFile, persistence);
    disposableFetchCount = 0;
    disposableFetchBody = syntheticDisposableSnapshot(130);
    const recovered = await rpc<DisposableRefreshResult>(
      instance,
      "refresh-disposable",
    );
    assert.equal(recovered.ok, true);
    assert.equal(recovered.count, 131);
    assert.equal(disposableFetchCount, 1);
    const recoveredAfterCorruption = await readDisposableMeta(instance);
    assert.equal(recoveredAfterCorruption.count, 131);
    assert.equal(recoveredAfterCorruption.lastError, null);
    const validDomains = (await readKv(instance, "disposable:domains"))[0]?.[1];
    assert.ok(
      typeof validDomains === "string" &&
        validDomains.includes("synthetic-129.example"),
    );
  } finally {
    await instance.dispose();
  }
});
