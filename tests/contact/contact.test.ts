import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { POST } from "../../src/pages/api/contact";
import {
  checkSubmissionLimits,
  isDisposableDomainWithEnv,
  parseAndValidate,
  recordSubmission,
  submissionFingerprint,
} from "../../src/lib/contact/schema";
import { env as workerEnv } from "./worker-env";
import { handleContactMailFlow } from "../../src/lib/mail/mailer";
import en from "../../src/lib/i18n/en";
import de from "../../src/lib/i18n/de";
import { enqueuePending } from "../../src/lib/data/store";
import { sendSlackMessage } from "../../src/lib/slack";
import { sendStoredRelayBody } from "../../src/lib/mail";
import mailQueueWorker from "../../workers/mail-queue";
import type {
  ContactFormSubmission,
  QueuedNotification,
} from "../../src/lib/mail/types";

type FetchCall = {
  url: string;
  init: RequestInit | undefined;
  json: Record<string, unknown> | undefined;
};

type FetchOverride = (call: FetchCall) => Response | Promise<Response>;

type RouteFetchOverrides = {
  siteverify?: FetchOverride;
  rateLimit?: FetchOverride;
  relay?: FetchOverride;
  queue?: FetchOverride;
  slack?: FetchOverride;
};

const BASE_ENV: Record<string, string> = {
  TURNSTILE_SECRET: "turnstile-test-secret",
  STELLAR_RELAY_URL: "https://api.example.com/sendmail.php",
  STELLAR_RELAY_TOKEN: "relay-token",
  STELLAR_HMAC_SECRET: "hmac-secret",
  MAIL_QUEUE_URL: "https://api.example.com/queue.php",
  MAIL_TO: "owner@example.com",
  MAIL_FROM_AUTOREPLY: "autoreply@example.com",
  SLACK_WEBHOOK_URL: "https://hooks.example.com/slack",
};

const originalFetch = globalThis.fetch;
const originalConsole = {
  log: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error,
};

let calls: FetchCall[] = [];
let consoleEvents: { level: string; text: string }[] = [];
let timeShiftMs = 0;
const realDateNow = Date.now;

function advanceTime(ms: number): void {
  timeShiftMs += ms;
}

function recordConsole(level: string, args: unknown[]): void {
  consoleEvents.push({
    level,
    text: args
      .map((arg) =>
        typeof arg === "string"
          ? arg
          : arg instanceof Error
            ? `${arg.name}: ${arg.message}`
            : JSON.stringify(arg),
      )
      .join(" "),
  });
}

function captureConsole(): void {
  console.log = (...args: unknown[]) => recordConsole("log", args);
  console.info = (...args: unknown[]) => recordConsole("info", args);
  console.warn = (...args: unknown[]) => recordConsole("warn", args);
  console.error = (...args: unknown[]) => recordConsole("error", args);
}

function restoreConsole(): void {
  console.log = originalConsole.log;
  console.info = originalConsole.info;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
}

function mockFetch(handler: (call: FetchCall) => Response | Promise<Response>): void {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    let json: Record<string, unknown> | undefined;
    if (typeof init?.body === "string") {
      try {
        const parsed: unknown = JSON.parse(init.body);
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
          json = parsed as Record<string, unknown>;
        }
      } catch {
        // Form/URLSearchParams bodies are not JSON.
      }
    }
    const call: FetchCall = { url, init, json };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function routeFetch(overrides: RouteFetchOverrides = {}): void {
  mockFetch((call) => {
    if (call.url.includes("challenges.cloudflare.com")) {
      return (
        overrides.siteverify?.(call) ??
        jsonResponse({ success: true, action: "contact", hostname: "amanssur.com" })
      );
    }
    if (call.url.endsWith("/rate-limit.php")) {
      return (
        overrides.rateLimit?.(call) ??
        jsonResponse({ success: true, allowed: true })
      );
    }
    if (call.url.endsWith("/sendmail.php")) {
      return overrides.relay?.(call) ?? new Response("OK", { status: 200 });
    }
    if (call.url.endsWith("/queue.php")) {
      return overrides.queue?.(call) ?? jsonResponse({ success: true });
    }
    if (call.url.includes("hooks.example.com")) {
      return overrides.slack?.(call) ?? new Response("ok", { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
}

function setWorkerEnv(overrides: Record<string, string> = {}): void {
  for (const key of Object.keys(workerEnv)) delete workerEnv[key];
  Object.assign(workerEnv, BASE_ENV, overrides);
}

function contactValues(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    phone: "",
    company: "",
    website: "",
    message: "Hello there, I would like to talk about a project.",
    reason: "collaboration",
    lang: "en",
    consent: "on",
    contactGuard: "",
    "cf-turnstile-response": "valid-token",
    ...overrides,
  };
}

function contactForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(contactValues(overrides))) {
    form.set(key, value);
  }
  return form;
}

async function postContact(
  ip: string,
  overrides: Record<string, string> = {},
  headers: Record<string, string> = {},
): Promise<Response> {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(contactValues(overrides))) {
    body.set(key, value);
  }
  const request = new Request("https://amanssur.com/api/contact", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      origin: "https://amanssur.com",
      "cf-ray": "ray-test",
      ...headers,
    },
    body,
  });
  return POST({
    request,
    clientAddress: ip,
  } as unknown as Parameters<typeof POST>[0]);
}

function relayCalls(): FetchCall[] {
  return calls.filter((call) => call.url.endsWith("/sendmail.php"));
}

function queueCalls(): FetchCall[] {
  return calls.filter((call) => call.url.endsWith("/queue.php"));
}

function slackCalls(): FetchCall[] {
  return calls.filter((call) => call.url.includes("hooks.example.com"));
}

function decisions(): Record<string, unknown>[] {
  return consoleEvents
    .filter((event) => event.text.includes("[contact-decision]"))
    .map((event) => {
      const start = event.text.indexOf("{");
      return JSON.parse(event.text.slice(start)) as Record<string, unknown>;
    });
}

function slackText(call: FetchCall | undefined): string {
  return String((call?.json as { text?: unknown } | undefined)?.text ?? "");
}

function mailFlowParams(
  overrides: Partial<Parameters<typeof handleContactMailFlow>[0]> = {},
): Parameters<typeof handleContactMailFlow>[0] {
  return {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    message: "Hello there, I would like to talk about a project.",
    lang: "en",
    ip: "203.0.113.20",
    notifText: "Notification body",
    notifHtml: "<p>Notification body</p>",
    notifSubject: "New inquiry",
    ar: { subject: "Thanks", text: "Auto-reply body", html: "<p>Auto-reply body</p>" },
    slackCtx: "From: Ada Lovelace <ada@example.org>",
    submission: {
      submissionId: "test-submission-1234",
      digest: {
        ts: "2026-12-18T00:00:00.000Z",
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.org",
        reason: "Collaboration",
        subject: "",
        message: "Hello there, I would like to talk about a project.",
        lang: "en",
      },
    },
    env: { ...BASE_ENV },
    isProd: true,
    ...overrides,
  };
}

beforeEach(() => {
  calls = [];
  consoleEvents = [];
  timeShiftMs = 0;
  Date.now = () => realDateNow() + timeShiftMs;
  captureConsole();
});

afterEach(() => {
  restoreConsole();
  Date.now = realDateNow;
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(workerEnv)) delete workerEnv[key];
});

test("validation trims required fields and rejects whitespace-only values", () => {
  assert.throws(() => parseAndValidate(contactForm({ firstName: "   " })));
  assert.throws(() => parseAndValidate(contactForm({ lastName: "   " })));
  assert.throws(() => parseAndValidate(contactForm({ message: "   " })));
  assert.throws(() => parseAndValidate(contactForm({ reason: "other" })));

  const parsed = parseAndValidate(
    contactForm({
      firstName: "  Ada  ",
      lastName: "  Lovelace  ",
      message: "  Hello there  ",
      reason: "other",
      subject: "  Project inquiry  ",
    }),
  );
  assert.equal(parsed.data.firstName, "Ada");
  assert.equal(parsed.data.lastName, "Lovelace");
  assert.equal(parsed.data.message, "Hello there");
  assert.equal(parsed.data.subjectOther, "Project inquiry");
});

test("optional disposable-domain lookup does not warn", () => {
  assert.equal(isDisposableDomainWithEnv("example.com", {}), false);
  assert.equal(
    isDisposableDomainWithEnv("blocked.example", {
      DISPOSABLE_EXTRA: "blocked.example",
    }),
    true,
  );
  assert.ok(!consoleEvents.some((event) => event.text.includes("[schema.env]")));
});

test("submission fingerprint covers corrections and normalizes equivalent input", async () => {
  const base: ContactFormSubmission = {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    phone: "+1 555 0100",
    company: "Analytical Engines",
    website: "example.com",
    reason: "other",
    subjectOther: "Project",
    message: "Hello there",
    lang: "en",
  };
  const baseHash = await submissionFingerprint(base);

  const variants: Array<[string, Partial<ContactFormSubmission>]> = [
    ["firstName", { firstName: "Grace" }],
    ["lastName", { lastName: "Hopper" }],
    ["email", { email: "grace@example.org" }],
    ["phone", { phone: "+1 555 0199" }],
    ["company", { company: "Another Company" }],
    ["website", { website: "https://other.example" }],
    ["reason", { reason: "collaboration" }],
    ["subjectOther", { subjectOther: "Other project" }],
    ["message", { message: "A different message" }],
  ];
  for (const [field, patch] of variants) {
    assert.notEqual(
      await submissionFingerprint({ ...base, ...patch }),
      baseHash,
      field,
    );
  }

  const equivalent = await submissionFingerprint({
    ...base,
    firstName: "  Ada  ",
    lastName: " Lovelace ",
    email: " ADA@EXAMPLE.ORG ",
    phone: "+1   555 0100",
    company: " Analytical   Engines ",
    website: " example.com ",
    subjectOther: "  Project  ",
    message: "Hello   there",
  });
  assert.equal(equivalent, baseHash);
});

test("submission quota checks are read-only until accepted", () => {
  const ip = "198.51.100.99";
  assert.equal(checkSubmissionLimits(ip), true);
  assert.equal(checkSubmissionLimits(ip), true);
  recordSubmission(ip);
  assert.equal(checkSubmissionLimits(ip), false);
});

test("contact route accepts browser id, subject without JS, and stays private in telemetry", async () => {
  setWorkerEnv();
  routeFetch();
  const response = await postContact(
    "203.0.113.10",
    {
      submissionId: "browser-key-12345678",
      reason: "other",
      subject: "Project inquiry",
    },
    { accept: "text/html" },
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/html/);
  assert.match(await response.text(), /<html/);

  const relay = relayCalls();
  assert.equal(relay.length, 2);
  const notification = relay.find((call) => call.json?.smtpAccount === "form");
  assert.ok(notification);
  assert.equal(notification.json?.submissionId, "browser-key-12345678");
  const digest = notification.json?.digest as Record<string, unknown> | undefined;
  assert.equal(digest?.subject, "Project inquiry");
  assert.ok(relay.every((call) => call.init?.signal instanceof AbortSignal));

  const decision = decisions();
  assert.equal(decision.length, 1);
  assert.equal(decision[0]?.outcome, "accepted");
  assert.equal(decision[0]?.senderDomain, "example.org");
  assert.equal(decision[0]?.turnstile, "passed");
  assert.ok(
    !consoleEvents.some((event) => event.text.includes("appendSubmission")),
  );
  assert.ok(!consoleEvents.some((event) => event.text.includes("ada@example.org")));
});

test("contact route validates browser submission ids and generates one when absent", async () => {
  setWorkerEnv();
  routeFetch();
  let response = await postContact("203.0.113.11", { submissionId: "short" });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);

  response = await postContact("203.0.113.12", { submissionId: "" });
  assert.equal(response.status, 200);
  const notification = relayCalls().find(
    (call) => call.json?.smtpAccount === "form",
  );
  assert.match(String(notification?.json?.submissionId), /^[A-Za-z0-9_-]{8,80}$/);
});

test("spam gate rejects missing challenge and honeypot before mail", async () => {
  setWorkerEnv();
  routeFetch();
  let response = await postContact("203.0.113.13", {
    "cf-turnstile-response": "",
  });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);

  response = await postContact("203.0.113.14", { contactGuard: "filled" });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("failed delivery and duplicates do not consume accepted-submission quota", async () => {
  setWorkerEnv();
  let failMail = true;
  routeFetch({
    relay: () =>
      failMail
        ? new Response("down", { status: 500 })
        : new Response("OK", { status: 200 }),
    queue: () =>
      failMail
        ? new Response("down", { status: 500 })
        : jsonResponse({ success: true }),
  });

  const ip = "198.51.100.20";
  let response = await postContact(ip, {
    email: "quota@example.org",
    message: "First attempt should fail delivery.",
  });
  assert.equal(response.status, 502);

  failMail = false;
  for (const suffix of ["one", "two", "three"]) {
    advanceTime(6_000);
    response = await postContact(ip, {
      email: "quota@example.org",
      message: `Accepted message ${suffix} for quota.`,
    });
    assert.equal(response.status, 200, suffix);
  }

  const dupIp = "198.51.100.21";
  response = await postContact(dupIp, {
    email: "duplicate@example.org",
    message: "Original inquiry message.",
  });
  assert.equal(response.status, 200);
  advanceTime(6_000);
  response = await postContact(dupIp, {
    email: "duplicate@example.org",
    message: "Original inquiry message.",
  });
  assert.equal(response.status, 429);
  for (const suffix of ["one", "two"]) {
    advanceTime(6_000);
    response = await postContact(dupIp, {
      email: "duplicate@example.org",
      message: `Corrected inquiry ${suffix}.`,
    });
    assert.equal(response.status, 200, suffix);
  }
});

test("correction to a meaningful field is not rejected as duplicate", async () => {
  setWorkerEnv();
  routeFetch();
  const ip = "198.51.100.23";
  let response = await postContact(ip, {
    email: "correction@example.org",
    message: "Need help with a project.",
    phone: "+1 555 0100",
    company: "Alpha",
    website: "alpha.example",
    firstName: "Ada",
  });
  assert.equal(response.status, 200);

  advanceTime(6_000);
  response = await postContact(ip, {
    email: "correction@example.org",
    message: "Need help with a project.",
    phone: "+1 555 0199",
    company: "Beta",
    website: "beta.example",
    firstName: "Grace",
  });
  assert.equal(response.status, 200);

  advanceTime(6_000);
  response = await postContact(ip, {
    email: "correction@example.org",
    message: "Need help with a project.",
    phone: "+1 555 0199",
    company: "Beta",
    website: "beta.example",
    firstName: "Grace",
  });
  assert.equal(response.status, 429);
});

test("production alerts use PROD and omit dev timing logs", async () => {
  setWorkerEnv();
  routeFetch({
    relay: () => new Response("relay down", { status: 500 }),
    queue: () => new Response("queue down", { status: 500 }),
  });
  const response = await postContact("203.0.113.30", {
    email: "prod@example.org",
    message: "Production failure check.",
  });
  assert.equal(response.status, 502);
  assert.equal(slackCalls().length, 1);
  assert.match(slackText(slackCalls()[0]), /^\[MAIL-LOST\]\[PROD\]/);
  assert.ok(!consoleEvents.some((event) => event.text.includes("[contact] validate=")));
  assert.ok(!consoleEvents.some((event) => event.text.includes("[DEV]")));
});

test("missing auto-reply config leaves notification delivery and alerts separately", async () => {
  const env = { ...BASE_ENV };
  delete env.MAIL_FROM_AUTOREPLY;
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) return new Response("OK", { status: 200 });
    if (call.url.includes("hooks.example.com")) return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const result = await handleContactMailFlow(mailFlowParams({ env }));
  assert.equal(result.ok, true);
  assert.equal(result.queued, false);
  assert.equal(relayCalls().length, 1);
  assert.equal(relayCalls()[0]?.json?.smtpAccount, "form");
  assert.equal(slackCalls().length, 1);
  const text = slackText(slackCalls()[0]);
  assert.match(text, /^\[MAIL-FAIL\]\[PROD\]/);
  assert.match(text, /MAIL_FROM_AUTOREPLY/);
});

test("missing auto-reply config does not block notification queue fallback", async () => {
  const env = { ...BASE_ENV };
  delete env.MAIL_FROM_AUTOREPLY;
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) return new Response("relay down", { status: 500 });
    if (call.url.endsWith("/queue.php")) return jsonResponse({ success: true });
    if (call.url.includes("hooks.example.com")) return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const result = await handleContactMailFlow(mailFlowParams({ env }));
  assert.equal(result.ok, true);
  assert.equal(result.queued, true);
  assert.equal(queueCalls().length, 1);
  const queued = queueCalls()[0]?.json;
  assert.equal(queued?.type, "notification");
  assert.equal(queued?.submissionId, "test-submission-1234");
  assert.ok(queued?.digest);
  const text = slackText(slackCalls()[0]);
  assert.match(text, /^\[MAIL-QUEUED\]\[PROD\]/);
  assert.match(text, /auto-reply could not be queued/);
  assert.match(text, /MAIL_FROM_AUTOREPLY/);
});

test("relay, queue and Slack fetches carry abort deadlines and queue metadata", async () => {
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) return new Response("OK", { status: 200 });
    if (call.url.endsWith("/queue.php")) return jsonResponse({ success: true });
    if (call.url.includes("hooks.example.com")) return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  await sendStoredRelayBody(BASE_ENV, {
    smtpAccount: "form",
    to: "owner@example.com",
    subject: "s",
    text: "t",
    html: "h",
  });
  const queued: QueuedNotification = {
    type: "notification",
    queuedAt: "2026-12-18T00:00:00.000Z",
    submissionId: "queue-id-12345678",
    digest: {
      ts: "2026-12-18T00:00:00.000Z",
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.org",
      reason: "Collaboration",
      subject: "",
      message: "Hello there",
      lang: "en",
    },
    relay: {
      smtpAccount: "form",
      to: "owner@example.com",
      from: "Ada Lovelace",
      replyTo: "Ada Lovelace <ada@example.org>",
      subject: "New inquiry",
      text: "body",
      html: "<p>body</p>",
    },
    payload: {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.org",
      message: "Hello there",
      lang: "en",
    },
  };
  await enqueuePending(queued, BASE_ENV);
  await sendSlackMessage("alert", BASE_ENV);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.init?.signal instanceof AbortSignal));
  const queueBody = calls[1]?.json;
  assert.equal(queueBody?.submissionId, queued.submissionId);
  assert.ok(queueBody?.digest);
  assert.deepEqual(queueBody?.relay, queued.relay);
});

test("notification timeout fallback preserves the submission identity", async () => {
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) {
      if (call.json?.smtpAccount === "form") {
        return Promise.reject(new DOMException("timed out", "AbortError"));
      }
      return new Response("OK", { status: 200 });
    }
    if (call.url.endsWith("/queue.php")) return jsonResponse({ success: true });
    if (call.url.includes("hooks.example.com")) return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const base = mailFlowParams();
  const result = await handleContactMailFlow({
    ...base,
    submission: { ...base.submission, submissionId: "retry-submission-1234" },
  });
  assert.equal(result.ok, true);
  assert.equal(result.queued, true);
  const relay = relayCalls();
  assert.equal(relay.length, 1);
  assert.equal(relay[0]?.json?.submissionId, "retry-submission-1234");
  assert.ok(relay[0]?.init?.signal instanceof AbortSignal);
  const queues = queueCalls();
  assert.equal(queues.length, 2);
  const notification = queues.find((call) => call.json?.type === "notification");
  assert.ok(notification);
  assert.equal(notification.json?.submissionId, "retry-submission-1234");
  assert.ok(notification.json?.digest);
  const relayBody = notification.json?.relay as Record<string, unknown> | undefined;
  assert.equal(relayBody?.submissionId, undefined);
  assert.equal(relayBody?.digest, undefined);
  const autoReply = queues.find((call) => call.json?.type === "autoresponder");
  assert.ok(autoReply);
  const autoRelay = autoReply.json?.relay as Record<string, unknown> | undefined;
  assert.equal(autoRelay?.smtpAccount, "autoreply");
});

test("local mail queue harness preserves root metadata and replays the stored relay", async () => {
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) return new Response("OK", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const values = new Map<string, string>();
  const kv = {
    get: async (key: string) => values.get(key) ?? null,
    put: async (key: string, value: string) => {
      values.set(key, value);
    },
  } as unknown as KVNamespace;
  const env = {
    ...BASE_ENV,
    MAIL_QUEUE: kv,
  } as unknown as Parameters<typeof mailQueueWorker.fetch>[1];
  const digest = {
    ts: "2026-12-18T00:00:00.000Z",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    reason: "Collaboration",
    subject: "",
    message: "Harness message",
    lang: "en",
  };
  const relay = {
    smtpAccount: "form",
    to: "owner@example.com",
    from: "Ada Lovelace",
    replyTo: "Ada Lovelace <ada@example.org>",
    subject: "Stored relay subject",
    text: "Stored relay body",
    html: "<p>Stored relay body</p>",
  };
  const job = {
    type: "notification",
    queuedAt: "2026-12-18T12:00:00.000Z",
    submissionId: "harness-id-1234",
    digest,
    payload: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.org" },
    relay,
  };

  let response = await mailQueueWorker.fetch(
    new Request("https://queue.local/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(job),
    }),
    env,
  );
  assert.equal(response.status, 201);
  const stored = JSON.parse(values.get("queue") ?? "[]") as Array<Record<string, unknown>>;
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.submissionId, "harness-id-1234");
  assert.deepEqual(stored[0]?.digest, digest);
  assert.deepEqual(stored[0]?.relay, relay);

  response = await mailQueueWorker.fetch(new Request("https://queue.local/"), env);
  assert.equal(response.status, 200);
  assert.equal(relayCalls().length, 1);
  assert.deepEqual(relayCalls()[0]?.json, relay);
  assert.deepEqual(JSON.parse(values.get("queue") ?? "[]"), []);
});

test("local form source carries no-JS subject fallback and no stale logger", () => {
  const formSource = readFileSync(
    path.resolve("src/components/home/ContactForm.svelte"),
    "utf8",
  );
  assert.match(formSource, /<noscript>[\s\S]*?name="subject"[\s\S]*?<\/noscript>/);
  assert.match(formSource, /name="submissionId"/);
  assert.match(
    formSource,
    /<noscript>\s*<p[^>]*>\{form\.enableJavaScript\}<\/p>\s*<\/noscript>\s*<button type="submit"/,
  );
  assert.equal(
    en.contact.form.enableJavaScript,
    "Please enable JavaScript in your browser to submit this form.",
  );
  assert.equal(
    de.contact.form.enableJavaScript,
    "Bitte aktiviere JavaScript in deinem Browser, um dieses Formular abzusenden.",
  );

  const contactSource = readFileSync(
    path.resolve("src/pages/api/contact.ts"),
    "utf8",
  );
  const storeSource = readFileSync(path.resolve("src/lib/data/store.ts"), "utf8");
  const transformSource = readFileSync(
    path.resolve("src/lib/contact/transform.ts"),
    "utf8",
  );
  assert.ok(!contactSource.includes("appendSubmission"));
  assert.ok(!storeSource.includes("appendSubmission"));
  assert.ok(!transformSource.includes("buildSubmissionRecord"));

  const pkg = JSON.parse(readFileSync(path.resolve("package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  };
  assert.equal(pkg.scripts?.["deploy:worker"], undefined);
});
