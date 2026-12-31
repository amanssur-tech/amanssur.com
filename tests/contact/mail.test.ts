import { test } from "node:test";
import assert from "node:assert/strict";
import { env as workerEnv } from "./worker-env";
import { createFakeContactState } from "./fake-state";
import { sendStoredRelayBody } from "../../src/lib/mail";
import { sendSlackMessage } from "../../src/lib/slack";
import {
  BASE_ENV,
  advanceTime,
  decisions,
  getCalls,
  installContactHarness,
  jobs,
  mockFetch,
  postContact,
  relayCalls,
  routeFetch,
  setWorkerEnv,
  slackCalls,
  slackText,
  submissionKeys,
} from "./test-harness";

installContactHarness();

test("queued notification and auto-reply jobs are stored and retried", async () => {
  const fake = setWorkerEnv();
  routeFetch({
    relay: () => new Response("relay down", { status: 500 }),
  });
  const response = await postContact("198.51.100.42", {
    email: "queued@example.org",
    message: "Notification should be queued for retry.",
    submissionId: "queued-submission-1",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; queued: boolean };
  assert.equal(body.ok, true);
  assert.equal(body.queued, true);
  assert.equal(jobs(fake).length, 2);
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(relayCalls().length, 2);
  assert.deepEqual(
    relayCalls()
      .map((call) => new Headers(call.init?.headers).get("idempotency-key"))
      .sort(),
    ["queued-submission-1:autoreply", "queued-submission-1:notification"],
  );
  assert.equal(slackCalls().length, 2);
  const firstAlert = slackText(slackCalls()[0]);
  assert.match(
    firstAlert,
    /^\[MAIL-QUEUED\]\[PROD\] notification delivery attempt failed; retry scheduled/,
  );
  assert.match(firstAlert, /Submission: queued-submission-1/);
  assert.match(firstAlert, /From: Ada Lovelace <queued@example.org>/);
  assert.match(firstAlert, /Reason: Collaboration/);
  assert.match(firstAlert, /Lang: en/);
  assert.match(firstAlert, /Msg: Notification should be queued for retry\./);
  const secondAlert = slackText(slackCalls()[1]);
  assert.match(
    secondAlert,
    /^\[MAIL-QUEUED\]\[PROD\] auto-reply delivery attempt failed; retry scheduled/,
  );
  assert.match(secondAlert, /Submission: queued-submission-1/);

  const next = fake.alarmAt();
  assert.ok(next !== null);
  routeFetch();
  advanceTime(Math.max(1, next - Date.now()) + 1);
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  assert.equal(slackCalls().length, 0);
  const retries = relayCalls();
  assert.equal(retries.length, 2);
  assert.ok(retries.some((call) => call.json?.smtpAccount === "form"));
  assert.ok(retries.some((call) => call.json?.smtpAccount === "autoreply"));
  assert.deepEqual(
    retries
      .map((call) => new Headers(call.init?.headers).get("idempotency-key"))
      .sort(),
    ["queued-submission-1:autoreply", "queued-submission-1:notification"],
  );
});

test("persistence failure before acceptance leaves no submission or delivery", async () => {
  const fake = setWorkerEnv();
  const original = fake.binding.get("global");
  let fail = true;
  workerEnv.CONTACT_STATE = {
    idFromName: (name: string) => name,
    get: () => ({
      ...original,
      acceptSubmissionWithJobs: async (
        ...args: Parameters<typeof original.acceptSubmissionWithJobs>
      ) => {
        if (fail) {
          fail = false;
          throw new Error("state write failed");
        }
        return original.acceptSubmissionWithJobs(...args);
      },
    }),
  };
  routeFetch();
  const ip = "198.51.100.43";
  const submissionId = "lost-submission-1";
  let response = await postContact(ip, {
    email: "lost@example.org",
    message: "Acceptance persistence is temporarily unavailable.",
    submissionId,
  });
  assert.equal(response.status, 502);
  assert.equal(relayCalls().length, 0);
  assert.equal(submissionKeys(fake).length, 0);
  assert.equal(jobs(fake).length, 0);
  assert.equal(
    [...fake.kv.keys()].some((key) => key.startsWith("reservation:")),
    false,
  );

  advanceTime(5_001);
  response = await postContact(ip, {
    email: "lost@example.org",
    message: "Acceptance persistence is temporarily unavailable.",
    submissionId,
  });
  assert.equal(response.status, 200);
  assert.equal(relayCalls().length, 2);
  assert.equal(submissionKeys(fake).length, 1);
});

test("missing auto-reply config leaves notification delivery and alerts separately", async () => {
  const fake = setWorkerEnv();
  delete (workerEnv as Record<string, unknown>).MAIL_FROM_AUTOREPLY;
  routeFetch();
  const response = await postContact("198.51.100.44", {
    email: "no-autoreply@example.org",
    submissionId: "missing-autoreply-1",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { queued?: boolean };
  assert.equal(body.queued, undefined);
  assert.equal(relayCalls().length, 1);
  assert.equal(relayCalls()[0]?.json?.smtpAccount, "form");
  assert.equal(jobs(fake).length, 0);
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(slackCalls().length, 1);
  assert.match(slackText(slackCalls()[0]), /^\[MAIL-FAIL\]\[PROD\]/);
  assert.match(slackText(slackCalls()[0]), /MAIL_FROM_AUTOREPLY/);
});

test("missing auto-reply config does not block notification queue fallback", async () => {
  const fake = setWorkerEnv();
  delete (workerEnv as Record<string, unknown>).MAIL_FROM_AUTOREPLY;
  routeFetch({
    relay: () => new Response("relay down", { status: 500 }),
  });
  const response = await postContact("198.51.100.45", {
    email: "no-autoreply-queued@example.org",
    submissionId: "missing-autoreply-queued-1",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { queued?: boolean };
  assert.equal(body.queued, true);
  assert.equal(jobs(fake).length, 1);
  assert.equal(jobs(fake)[0]?.kind, "notification");
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(slackCalls().length, 2);
  assert.match(
    slackText(slackCalls()[0]),
    /^\[MAIL-QUEUED\]\[PROD\] notification delivery attempt failed/,
  );
  assert.match(
    slackText(slackCalls()[0]),
    /Submission: missing-autoreply-queued-1/,
  );
  assert.match(
    slackText(slackCalls()[1]),
    /^\[MAIL-FAIL\]\[PROD\] auto-reply could not be queued/,
  );
});

test("notification timeout keeps acceptance and relay bodies for retry", async () => {
  const fake = setWorkerEnv();
  routeFetch({
    relay: (call) => {
      if (call.json?.smtpAccount === "form") {
        return Promise.reject(new DOMException("timed out", "AbortError"));
      }
      return new Response("OK", { status: 200 });
    },
  });
  const response = await postContact("198.51.100.46", {
    email: "retry-timeout@example.org",
    submissionId: "retry-submission-1234",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { queued?: boolean };
  assert.equal(body.queued, true);
  const queuedJobs = jobs(fake);
  assert.equal(queuedJobs.length, 1);
  assert.equal(queuedJobs[0]?.kind, "notification");
  const relay = (queuedJobs[0]?.relay ?? {}) as Record<string, unknown>;
  assert.equal(relay.submissionId, undefined);
  assert.equal(relay.digest, undefined);
  assert.ok(typeof queuedJobs[0]?.lastError === "string");
  const stored = fake.kv.get("submission:retry-submission-1234") as
    { id?: string } | undefined;
  assert.equal(stored?.id, "retry-submission-1234");

  const next = fake.alarmAt();
  assert.ok(next !== null);
  routeFetch();
  advanceTime(Math.max(1, next - Date.now()) + 1);
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  const retried = relayCalls();
  assert.equal(retried.length, 1);
  assert.equal(retried[0]?.json?.smtpAccount, "form");
  assert.equal(
    new Headers(retried[0]?.init?.headers).get("idempotency-key"),
    "retry-submission-1234:notification",
  );
});

test("partial delivery keeps the failed auto-reply job for retry", async () => {
  const fake = setWorkerEnv();
  routeFetch({
    relay: (call) =>
      call.json?.smtpAccount === "autoreply"
        ? new Response("auto-reply down", { status: 500 })
        : new Response("OK", { status: 200 }),
  });
  const response = await postContact("198.51.100.47", {
    email: "partial@example.org",
    submissionId: "partial-delivery-1",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { queued?: boolean };
  assert.equal(body.queued, undefined);
  assert.equal(relayCalls().length, 2);
  const queuedJobs = jobs(fake);
  assert.equal(queuedJobs.length, 1);
  assert.equal(queuedJobs[0]?.kind, "autoreply");
  assert.equal(queuedJobs[0]?.attempts, 1);
  assert.ok(typeof queuedJobs[0]?.lastError === "string");
  assert.equal(submissionKeys(fake).length, 1);
  assert.match(slackText(slackCalls()[0]), /^\[MAIL-QUEUED\]\[PROD\]/);
  assert.match(slackText(slackCalls()[0]), /auto-reply/);

  const next = fake.alarmAt();
  assert.ok(next !== null);
  routeFetch();
  advanceTime(Math.max(1, next - Date.now()) + 1);
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  assert.equal(relayCalls().length, 1);
  assert.equal(relayCalls()[0]?.json?.smtpAccount, "autoreply");
  assert.equal(
    new Headers(relayCalls()[0]?.init?.headers).get("idempotency-key"),
    "partial-delivery-1:autoreply",
  );
  assert.equal(submissionKeys(fake).length, 1);
});

test("accepted outbox survives failed immediate drain and retries once", async () => {
  const fake = setWorkerEnv();
  routeFetch();
  const original = fake.state.deliverOutboxNow.bind(fake.state);
  let failDrain = true;
  fake.state.deliverOutboxNow = async (submissionId) => {
    if (failDrain) {
      failDrain = false;
      throw new Error("immediate drain unavailable");
    }
    return original(submissionId);
  };
  const ip = "198.51.100.48";
  const submissionId = "outbox-drain-fail-1";
  let response = await postContact(ip, {
    email: "drain-fail@example.org",
    submissionId,
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { queued?: boolean };
  assert.equal(body.queued, true);
  assert.equal(relayCalls().length, 0);
  assert.equal(jobs(fake).length, 2);
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(slackCalls().length, 0);

  advanceTime(5_001);
  response = await postContact(ip, {
    email: "drain-fail@example.org",
    submissionId,
  });
  assert.equal(response.status, 200);
  assert.equal(relayCalls().length, 0);
  assert.equal(jobs(fake).length, 2);
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(decisions().at(-1)?.outcome, "accepted_duplicate");

  routeFetch();
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  assert.equal(relayCalls().length, 2);
  assert.deepEqual(
    relayCalls()
      .map((call) => new Headers(call.init?.headers).get("idempotency-key"))
      .sort(),
    [`${submissionId}:autoreply`, `${submissionId}:notification`],
  );
  assert.equal(slackCalls().length, 0);
});

test("Slack webhook failure cannot block a durable retry or later recovery", async () => {
  const fake = setWorkerEnv();
  routeFetch({
    relay: () => new Response("relay down", { status: 500 }),
    slack: () => new Response("webhook down", { status: 500 }),
  });
  const response = await postContact("198.51.100.49", {
    email: "retry-alert-down@example.org",
    submissionId: "retry-alert-down-1",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, queued: true });
  assert.equal(slackCalls().length, 2);
  assert.equal(jobs(fake).length, 2);
  assert.ok(
    jobs(fake).every((job) => job.state === "pending" && job.attempts === 1),
  );
  const next = fake.alarmAt();
  assert.ok(next !== null);
  routeFetch();
  advanceTime(Math.max(1, next - Date.now()) + 1);
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  assert.equal(relayCalls().length, 2);
  assert.equal(slackCalls().length, 0);
  assert.equal(submissionKeys(fake).length, 1);
});

test("relay, queue and Slack fetches carry abort deadlines", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php"))
      return new Response("OK", { status: 200 });
    if (call.url.includes("hooks.example.com"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  await sendStoredRelayBody(BASE_ENV, {
    smtpAccount: "form",
    to: "owner@example.com",
    subject: "s",
    text: "t",
    html: "h",
  });
  const queued = await fake.state.enqueueJob({
    kind: "notification",
    relay: {
      smtpAccount: "form",
      to: "owner@example.com",
      from: "Ada Lovelace",
      replyTo: "Ada Lovelace <ada@example.org>",
      subject: "Stored relay subject",
      text: "Stored relay body",
      html: "<p>Stored relay body</p>",
    },
    submissionId: "queue-id-12345678",
  });
  assert.equal(queued.queued, true);
  await fake.state.alarm();
  await sendSlackMessage("alert", BASE_ENV);
  assert.equal(getCalls().length, 3);
  assert.ok(
    getCalls().every((call) => call.init?.signal instanceof AbortSignal),
  );
  assert.equal(relayCalls().length, 2);
});

test("retry jobs use bounded exponential backoff and permanent failure alerts", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php"))
      return new Response("relay down", { status: 500 });
    if (call.url.includes("hooks.example.com"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  assert.equal(
    (
      await fake.state.enqueueJob({
        kind: "autoreply",
        relay: {
          smtpAccount: "autoreply",
          to: "ada@example.org",
          subject: "s",
          text: "t",
          html: "h",
        },
      })
    ).queued,
    true,
  );
  await fake.state.alarm();
  let current = jobs(fake)[0];
  assert.equal(current?.attempts, 1);
  assert.equal(current?.state, "pending");
  assert.ok(typeof current?.nextAttemptAt === "number");
  const firstRetryAt = current?.nextAttemptAt as number;
  const firstDelay = firstRetryAt - Date.now();
  assert.ok(firstDelay > 119_000 && firstDelay <= 120_000, String(firstDelay));
  await fake.state.alarm();
  assert.equal(relayCalls().length, 1);
  advanceTime(120_001);
  await fake.state.alarm();
  current = jobs(fake)[0];
  assert.equal(current?.attempts, 2);
  const secondDelay = (current?.nextAttemptAt as number) - Date.now();
  assert.ok(
    secondDelay > 239_000 && secondDelay <= 240_000,
    String(secondDelay),
  );

  for (let i = 0; i < 28; i += 1) {
    advanceTime(24 * 60 * 60 * 1000);
    await fake.state.alarm();
  }
  assert.equal(jobs(fake).length, 0);
  assert.match(
    slackText(slackCalls().at(-1)),
    /\[MAIL-FAIL\] auto-reply permanently failed after retries/,
  );
});

test("exhausted notification queue alerts and later submissions recover", async () => {
  const fake = setWorkerEnv();
  routeFetch({
    relay: () => new Response("relay down", { status: 500 }),
  });
  let response = await postContact("198.51.100.70", {
    email: "queue-exhaust@example.org",
    message: "This submission exhausts its queued notification.",
    submissionId: "queue-exhaust-1",
  });
  assert.equal(response.status, 200);
  const firstBody = (await response.json()) as { queued?: boolean };
  assert.equal(firstBody.queued, true);
  assert.ok(jobs(fake).length > 0);

  for (let i = 0; i < 40 && jobs(fake).length > 0; i += 1) {
    const next = fake.alarmAt();
    if (next !== null) advanceTime(Math.max(1, next - Date.now()) + 1);
    await fake.state.alarm();
  }
  assert.equal(jobs(fake).length, 0);
  const alerts = slackCalls().map(slackText);
  assert.ok(
    alerts.some((text) =>
      text.includes("notification permanently failed after retries"),
    ),
  );

  routeFetch();
  response = await postContact("198.51.100.71", {
    email: "queue-recovered@example.org",
    message: "A later submission should deliver after the queue recovers.",
    submissionId: "queue-recovered-1",
  });
  assert.equal(response.status, 200);
  assert.equal(relayCalls().length, 2);
  assert.ok(submissionKeys(fake).includes("submission:queue-recovered-1"));
});

test("ten pending jobs trigger queue-health Slack and email alerts once per interval", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) {
      if (call.json?.subject === "Mail queue needs attention") {
        return new Response("OK", { status: 200 });
      }
      return new Response("relay down", { status: 500 });
    }
    if (call.url.includes("hooks.example.com"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  for (let i = 0; i < 10; i += 1) {
    await fake.state.enqueueJob({
      kind: "autoreply",
      relay: {
        smtpAccount: "autoreply",
        to: "ada@example.org",
        subject: "s",
        text: "t",
        html: "h",
      },
    });
  }
  await fake.state.alarm();
  const slack = slackCalls();
  assert.equal(slack.length, 1);
  assert.match(
    slackText(slack[0]),
    /^\[QUEUE-HEALTH\] 10 mail job\(s\) waiting for delivery/,
  );
  const healthEmail = relayCalls().find(
    (call) => call.json?.subject === "Mail queue needs attention",
  );
  assert.ok(healthEmail);
  assert.equal(healthEmail.json?.smtpAccount, "form");

  const alertCount = slack.length + relayCalls().length;
  await fake.state.alarm();
  assert.equal(slackCalls().length + relayCalls().length, alertCount);
  assert.equal(fake.env.MAIL_TO, "owner@example.com");
});
