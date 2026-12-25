import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { serialize } from "node:v8";
import { buildContactStateExport } from "../../scripts/contact/contact-state-export.mjs";
import { POST } from "../../src/pages/api/contact";
import { isDisposableDomain } from "../../src/lib/antispam/disposable";
import {
  isDisposableDomainWithEnv,
  parseAndValidate,
  submissionFingerprint,
} from "../../src/lib/contact/schema";
import { env as workerEnv } from "./worker-env";
import { createFakeContactState, type FakeContactState } from "./fake-state";
import { normalizePhone } from "../../src/lib/contact/transform";
import { handleContactMailFlow } from "../../src/lib/mail/mailer";
import en from "../../src/lib/i18n/en";
import de from "../../src/lib/i18n/de";
import { sendSlackMessage } from "../../src/lib/slack";
import { sendStoredRelayBody } from "../../src/lib/mail";
import {
  cutUtf8,
  formatWeeklyDigest,
  nextWeeklyDigestAt,
  truncateDigestText,
} from "../../src/lib/contact/digest";
import {
  parseBlocklist,
  isBlockedSubmission,
} from "../../src/lib/contact/blocklist";
import type {
  ContactFormSubmission,
  SubmissionDigest,
} from "../../src/lib/mail/types";

type FetchCall = {
  url: string;
  init: RequestInit | undefined;
  json: Record<string, unknown> | undefined;
};

type FetchOverride = (call: FetchCall) => Response | Promise<Response>;

type RouteFetchOverrides = {
  siteverify?: FetchOverride;
  relay?: FetchOverride;
  slack?: FetchOverride;
};

const BASE_ENV: Record<string, string> = {
  TURNSTILE_SECRET: "turnstile-test-secret",
  STELLAR_RELAY_URL: "https://api.example.com/sendmail.php",
  STELLAR_RELAY_TOKEN: "relay-token",
  STELLAR_HMAC_SECRET: "hmac-secret",
  MAIL_TO: "owner@example.com",
  MAIL_FROM_AUTOREPLY: "autoreply@example.com",
  SLACK_WEBHOOK_URL: "https://hooks.example.com/slack",
  SLACK_DIGEST_WEBHOOK_URL: "https://hooks.example.com/digest",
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
let active: FakeContactState;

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

function mockFetch(
  handler: (call: FetchCall) => Response | Promise<Response>,
): void {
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
        if (
          parsed !== null &&
          typeof parsed === "object" &&
          !Array.isArray(parsed)
        ) {
          json = parsed as Record<string, unknown>;
        }
      } catch {
        // Form bodies are not JSON.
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
        jsonResponse({
          success: true,
          action: "contact",
          hostname: "amanssur.com",
        })
      );
    }
    if (call.url.endsWith("/sendmail.php")) {
      return overrides.relay?.(call) ?? new Response("OK", { status: 200 });
    }
    if (call.url.includes("hooks.example.com")) {
      return overrides.slack?.(call) ?? new Response("ok", { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
}

function setWorkerEnv(
  overrides: Record<string, string> = {},
): FakeContactState {
  for (const key of Object.keys(workerEnv)) delete workerEnv[key];
  Object.assign(workerEnv, BASE_ENV, overrides);
  active = createFakeContactState({ ...BASE_ENV, ...overrides });
  workerEnv.CONTACT_STATE = active.binding;
  return active;
}

function contactValues(
  overrides: Record<string, string> = {},
): Record<string, string> {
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

function slackCalls(): FetchCall[] {
  return calls.filter((call) => call.url.includes("hooks.example.com"));
}

function digestCalls(): FetchCall[] {
  return calls.filter((call) => call.url.endsWith("/digest"));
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

function digestRecord(
  overrides: Partial<SubmissionDigest> = {},
): SubmissionDigest {
  return {
    ts: "2026-12-18T00:00:00.000Z",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    reason: "Collaboration",
    subject: "",
    message: "Hello there, I would like to talk about a project.",
    lang: "en",
    ...overrides,
  };
}

function jobs(fake: FakeContactState): Array<Record<string, unknown>> {
  return [...fake.kv.entries()]
    .filter(([key]) => key.startsWith("job:"))
    .map(([, value]) => value as Record<string, unknown>);
}

function submissionKeys(fake: FakeContactState): string[] {
  return [...fake.kv.keys()].filter((key) => key.startsWith("submission:"));
}

function mailFlowParams(
  overrides: Partial<Parameters<typeof handleContactMailFlow>[0]> = {},
): Parameters<typeof handleContactMailFlow>[0] {
  const digest = digestRecord();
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
    ar: {
      subject: "Thanks",
      text: "Auto-reply body",
      html: "<p>Auto-reply body</p>",
    },
    slackCtx: "From: Ada Lovelace <ada@example.org>",
    env: { ...BASE_ENV },
    isProd: true,
    state: active.binding.get("global"),
    acceptance: {
      submissionId: "test-submission-1234",
      key: "rate-key-1234",
      fingerprint: "fingerprint-1234",
      digest,
    },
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

test("phone normalization accepts common international separators", () => {
  assert.equal(normalizePhone("+49 (0) 171-1234567"), "+4901711234567");
  assert.equal(normalizePhone("+1 555 0100"), "+15550100");
  assert.equal(normalizePhone("(555) 123-4567"), "5551234567");
  assert.equal(normalizePhone("(+49) 171 1234567"), "+491711234567");
  assert.equal(normalizePhone("no digits"), undefined);
});

test("optional disposable-domain lookup does not warn", () => {
  assert.equal(isDisposableDomainWithEnv("example.com", {}), false);
  assert.equal(
    isDisposableDomainWithEnv("blocked.example", {
      DISPOSABLE_EXTRA: "blocked.example",
    }),
    true,
  );
  assert.ok(
    !consoleEvents.some((event) => event.text.includes("[schema.env]")),
  );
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

test("blocklist matcher covers configured fields and ignores clean text", () => {
  const data: ContactFormSubmission = {
    firstName: "Spam",
    lastName: "Sender",
    email: "blocked@example.org",
    company: "Bad Company",
    website: "https://spam.example",
    message: "Please buy cheap tokens today",
    reason: "other",
    subjectOther: "Hello",
    lang: "en",
  };
  const clean: ContactFormSubmission = {
    ...data,
    firstName: "Real",
    lastName: "Person",
    email: "real@example.org",
    company: "Good Company",
    website: "https://good.example",
    message: "I would like to discuss a project.",
  };
  const matches: Array<{
    config: Record<string, string[]>;
    input: ContactFormSubmission;
    ip?: string;
  }> = [
    {
      config: { emails: ["blocked@example.org"] },
      input: { ...clean, email: "blocked@example.org" },
    },
    {
      config: { domains: ["example.org"] },
      input: { ...clean, email: "blocked@example.org" },
    },
    { config: { ips: ["198.51.100.9"] }, input: clean, ip: "198.51.100.9" },
    { config: { names: ["Spam Sender"] }, input: data },
    { config: { companies: ["Bad Company"] }, input: data },
    { config: { websites: ["spam.example"] }, input: data },
    { config: { messagePatterns: ["cheap tokens"] }, input: data },
  ];
  for (const item of matches) {
    const config = parseBlocklist(JSON.stringify(item.config));
    assert.equal(
      isBlockedSubmission(item.input, item.ip ?? "198.51.100.10", config),
      true,
      JSON.stringify(item.config),
    );
  }
  assert.equal(
    isBlockedSubmission(
      clean,
      "198.51.100.10",
      parseBlocklist(
        JSON.stringify({
          emails: ["blocked@example.org"],
          domains: ["blocked.example"],
          ips: ["198.51.100.9"],
          names: ["Spam Name"],
          companies: ["Bad Company"],
          websites: ["spam.example"],
          messagePatterns: ["cheap tokens"],
        }),
      ),
    ),
    false,
  );
  assert.deepEqual(parseBlocklist("{bad json"), {});
});

test("weekly digest schedule matches Mondays 09:00 Europe/Berlin across DST", () => {
  assert.equal(
    new Date(
      nextWeeklyDigestAt(Date.parse("2026-12-19T12:00:00+01:00")),
    ).toISOString(),
    "2026-12-21T08:00:00.000Z",
  );
  assert.equal(
    new Date(
      nextWeeklyDigestAt(Date.parse("2026-12-21T08:00:00Z")),
    ).toISOString(),
    "2026-12-28T08:00:00.000Z",
  );
  assert.equal(
    new Date(
      nextWeeklyDigestAt(Date.parse("2027-03-23T10:00:00Z")),
    ).toISOString(),
    "2027-03-29T07:00:00.000Z",
  );
});

test("digest formatting and utf-8 truncation stay bounded", () => {
  const text = formatWeeklyDigest([
    digestRecord({ subject: "Project", message: "First inquiry" }),
    digestRecord({
      firstName: "Grace",
      lastName: "Hopper",
      reason: "Recruitment",
    }),
  ]);
  assert.match(text, /^\*Weekly contact digest — 2 submissions\*/);
  assert.match(text, /By reason: Collaboration: 1 · Recruitment: 1/);
  assert.match(text, /Ada Lovelace/);
  assert.match(text, /Grace Hopper/);

  assert.equal(cutUtf8("äöü", 3), "ä");
  assert.equal(cutUtf8("äöü", 4), "äö");
  assert.equal(cutUtf8("abc", 10), "abc");
  assert.ok(Buffer.byteLength(truncateDigestText("ä".repeat(400), 101)) <= 101);
  assert.ok(truncateDigestText("ä".repeat(400), 101).endsWith("…"));
});

test("contact route accepts browser id, subject without JS, and stays private in telemetry", async () => {
  const fake = setWorkerEnv();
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
  assert.equal(notification.json?.submissionId, undefined);
  assert.equal(notification.json?.digest, undefined);
  assert.equal(notification.json?.subject !== undefined, true);
  assert.ok(relay.every((call) => call.init?.signal instanceof AbortSignal));

  const stored = fake.kv.get(`submission:browser-key-12345678`) as
    { digest?: { subject?: string }; id?: string } | undefined;
  assert.ok(stored);
  assert.equal(stored.id, "browser-key-12345678");
  assert.equal(stored.digest?.subject, "Project inquiry");

  const decision = decisions();
  assert.equal(decision.length, 1);
  assert.equal(decision[0]?.outcome, "accepted");
  assert.equal(decision[0]?.senderDomain, "example.org");
  assert.equal(decision[0]?.turnstile, "passed");
  assert.ok(
    !consoleEvents.some((event) => event.text.includes("ada@example.org")),
  );
});

test("Persian submission receives localized auto-reply, stored digest and RTL no-JS page", async () => {
  const fake = setWorkerEnv();
  routeFetch();
  const response = await postContact("203.0.113.44", {
    submissionId: "fa-submission-12345678",
    firstName: "امان",
    lastName: "منصور",
    message: "سلام، می‌خواهم درباره یک پروژه صحبت کنیم.",
    reason: "collaboration",
    lang: "fa-AF",
  });
  assert.equal(response.status, 200);

  const relay = relayCalls();
  const notification = relay.find((call) => call.json?.smtpAccount === "form");
  const autoReply = relay.find(
    (call) => call.json?.smtpAccount === "autoreply",
  );
  assert.ok(notification);
  assert.ok(autoReply);
  assert.match(String(notification.json?.subject), /همکاری/);
  assert.match(String(notification.json?.text), /Language: Persian \(Dari\)/);
  assert.match(String(notification.json?.html), /dir="auto"/);
  assert.equal(autoReply.json?.to, "ada@example.org");
  assert.match(String(autoReply.json?.subject), /همکاری/);
  assert.match(String(autoReply.json?.html), /lang="fa-AF" dir="rtl"/);
  assert.match(String(autoReply.json?.text), /سلام امان،/);
  assert.match(String(autoReply.json?.text), /با احترام،/);

  const stored = fake.kv.get("submission:fa-submission-12345678") as
    { digest?: { lang?: string; reason?: string } } | undefined;
  assert.ok(stored);
  assert.equal(stored.digest?.lang, "fa-AF");
  assert.equal(stored.digest?.reason, "همکاری");

  const htmlResponse = await postContact(
    "203.0.113.45",
    { submissionId: "fa-html-12345678", lang: "fa-AF" },
    { accept: "text/html" },
  );
  assert.equal(htmlResponse.status, 200);
  const html = await htmlResponse.text();
  assert.match(html, /^<!doctype html><html lang="fa-AF" dir="rtl">/);
  assert.match(html, /<title>تماس<\/title>/);
  assert.match(html, /بازگشت به صفحه/);
});

test("contact route validates browser submission ids and generates one when absent", async () => {
  const fake = setWorkerEnv();
  routeFetch();
  let response = await postContact("203.0.113.11", { submissionId: "short" });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);

  response = await postContact("203.0.113.12", { submissionId: "" });
  assert.equal(response.status, 200);
  const keys = submissionKeys(fake);
  assert.equal(keys.length, 1);
  assert.match(keys[0] ?? "", /^submission:[A-Za-z0-9_-]{8,80}$/);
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

test("attempt limit is shared and resets after a minute", async () => {
  setWorkerEnv();
  routeFetch();
  for (let i = 0; i < 5; i += 1) {
    const response = await postContact("203.0.113.15", { firstName: "   " });
    assert.equal(response.status, 400, `attempt ${i + 1}`);
  }
  let response = await postContact("203.0.113.15", { firstName: "   " });
  assert.equal(response.status, 429);
  advanceTime(60_001);
  response = await postContact("203.0.113.15", { firstName: "   " });
  assert.equal(response.status, 400);
});

test("rate-limited responses expose the actual retryAfter duration", async () => {
  setWorkerEnv();
  routeFetch();
  for (let i = 0; i < 5; i += 1) {
    await postContact("203.0.113.18", { firstName: "   " });
  }
  const response = await postContact("203.0.113.18", { firstName: "   " });
  assert.equal(response.status, 429);
  const headerSeconds = Number(response.headers.get("retry-after"));
  assert.ok(headerSeconds > 0 && headerSeconds <= 60);
  const payload = (await response.json()) as {
    retryAfter?: number;
    message?: string;
  };
  assert.equal(payload.retryAfter, headerSeconds);
  assert.match(payload.message ?? "", /(second|minute)/);
});

test("contact route returns structured field errors and generic abuse responses", async () => {
  setWorkerEnv();
  routeFetch();
  let response = await postContact("203.0.113.19", {
    firstName: "   ",
    email: "not-an-email",
  });
  assert.equal(response.status, 400);
  let payload = (await response.json()) as {
    errors?: Record<string, string>;
  };
  assert.equal(payload.errors?.firstName, "required");
  assert.equal(payload.errors?.email, "invalidEmail");
  assert.equal(calls.length, 0);

  response = await postContact("203.0.113.19", {
    reason: "other",
    subject: "",
  });
  assert.equal(response.status, 400);
  payload = (await response.json()) as { errors?: Record<string, string> };
  assert.equal(payload.errors?.subject, "required");
  assert.equal(calls.length, 0);

  response = await postContact("203.0.113.20", { contactGuard: "filled" });
  assert.equal(response.status, 400);
  const body = await response.text();
  assert.equal(body.includes("contactGuard"), false);
  assert.equal(calls.length, 0);
});

test("contact route accepts formatted international phone input and normalizes it", async () => {
  setWorkerEnv();
  routeFetch();
  const response = await postContact("203.0.113.21", {
    phone: "+49 (0) 171-1234567",
  });
  assert.equal(response.status, 200);
  const notification = relayCalls().find(
    (call) => call.json?.smtpAccount === "form",
  );
  assert.match(String(notification?.json?.text), /Phone: \+4901711234567/);
});

test("contact route preserves Dari and Arabic-Indic digits in phone numbers", async () => {
  for (const phone of [
    "+۹۳ ۷۰۰ ۰۰۰ ۰۰۰",
    "+٩٣ ٧٠٠ ٠٠٠ ٠٠٠",
    "+93 ۷۰۰ ۰۰۰ ۰۰۰",
  ]) {
    setWorkerEnv();
    routeFetch();
    const response = await postContact("203.0.113.21", {
      lang: "fa-AF",
      phone,
    });
    assert.equal(response.status, 200);
    const notification = relayCalls().find(
      (call) => call.json?.smtpAccount === "form",
    );
    assert.match(String(notification?.json?.text), /Phone: \+93700000000/);
  }
});

test("blocklist rejects before turnstile and before any delivery call", async () => {
  const fake = setWorkerEnv({
    CONTACT_BLOCKLIST: JSON.stringify({ emails: ["blocked@example.org"] }),
  });
  routeFetch();
  const response = await postContact("203.0.113.16", {
    email: "blocked@example.org",
  });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
  assert.equal(submissionKeys(fake).length, 0);
  assert.equal(jobs(fake).length, 0);
  assert.equal(decisions()[0]?.turnstile, "not_checked");
});

test("failed Turnstile verification consumes no submission or rate budget", async () => {
  const fake = setWorkerEnv();
  routeFetch({
    siteverify: () =>
      jsonResponse({
        success: false,
        "error-codes": ["invalid-input-response"],
      }),
  });
  let response = await postContact("203.0.113.17");
  assert.equal(response.status, 403);
  assert.equal(submissionKeys(fake).length, 0);
  assert.ok(![...fake.kv.keys()].some((key) => key.startsWith("rate:")));

  routeFetch();
  response = await postContact("203.0.113.17");
  assert.equal(response.status, 200);
  assert.equal(submissionKeys(fake).length, 1);
});

test("Durable Object enforces accepted quota and duplicate window atomically", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  const state = fake.state;
  const key = "rate-key";
  const digest = digestRecord();
  const accept = (id: string, fingerprint: string) =>
    state.acceptSubmission({ submissionId: id, key, fingerprint, digest });

  let reservation = await state.reserveSubmission(key, "fp-1");
  assert.equal(reservation.status, "allowed");
  assert.equal((await accept("submission-1", "fp-1")).accepted, true);
  advanceTime(5_001);
  reservation = await state.reserveSubmission(key, "fp-2");
  assert.equal(reservation.status, "allowed");
  assert.equal((await accept("submission-2", "fp-2")).accepted, true);
  advanceTime(5_001);
  reservation = await state.reserveSubmission(key, "fp-3");
  assert.equal(reservation.status, "allowed");
  assert.equal((await accept("submission-3", "fp-3")).accepted, true);
  advanceTime(5_001);
  reservation = await state.reserveSubmission(key, "fp-4");
  assert.equal(reservation.status, "limited");
  assert.ok(reservation.status === "limited" && reservation.retryAfter > 0);

  const duplicateState = createFakeContactState({ ...BASE_ENV }).state;
  assert.equal(
    (await duplicateState.reserveSubmission("dup-key", "same-fp")).status,
    "allowed",
  );
  assert.equal(
    (
      await duplicateState.acceptSubmission({
        submissionId: "duplicate-1",
        key: "dup-key",
        fingerprint: "same-fp",
        digest,
      })
    ).accepted,
    true,
  );
  advanceTime(6_000);
  assert.equal(
    (await duplicateState.reserveSubmission("dup-key", "same-fp")).status,
    "duplicate",
  );
  advanceTime(6_000);
  assert.equal(
    (await duplicateState.reserveSubmission("dup-key", "other-fp")).status,
    "allowed",
  );
});

test("same submission id is idempotent after the duplicate window", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  const digest = digestRecord();
  assert.equal(
    (
      await fake.state.acceptSubmission({
        submissionId: "idempotent-1",
        key: "idem-key",
        fingerprint: "idem-fp",
        digest,
      })
    ).accepted,
    true,
  );
  advanceTime(11 * 60_000);
  const reservation = await fake.state.reserveSubmission(
    "idem-key",
    "idem-fp",
    "idempotent-1",
  );
  assert.equal(reservation.status, "accepted");
});

test("route idempotent retry returns success without a second mail flow", async () => {
  const fake = setWorkerEnv();
  routeFetch();
  const ip = "198.51.100.50";
  let response = await postContact(ip, {
    email: "idempotent@example.org",
    message: "Same browser submission id.",
    submissionId: "idempotent-browser-1",
  });
  assert.equal(response.status, 200);
  assert.equal(relayCalls().length, 2);
  advanceTime(11 * 60_000);
  response = await postContact(ip, {
    email: "idempotent@example.org",
    message: "Same browser submission id.",
    submissionId: "idempotent-browser-1",
  });
  assert.equal(response.status, 200);
  assert.equal(relayCalls().length, 2);
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(decisions().at(-1)?.outcome, "accepted_duplicate");
});

test("route refused fourth accepted submission within five minutes", async () => {
  setWorkerEnv();
  routeFetch();
  const ip = "198.51.100.40";
  for (let i = 0; i < 4; i += 1) {
    if (i > 0) advanceTime(5_001);
    const response = await postContact(ip, {
      email: `quota-${i}@example.org`,
      message: `Accepted message number ${i}.`,
      submissionId: `quota-submission-${i}`,
    });
    assert.equal(response.status, i < 3 ? 200 : 429, `submission ${i}`);
  }
});

test("duplicate and corrected submissions behave through the route", async () => {
  const fake = setWorkerEnv();
  routeFetch();
  const ip = "198.51.100.41";
  let response = await postContact(ip, {
    email: "correction@example.org",
    message: "Need help with a project.",
    phone: "+1 555 0100",
    company: "Alpha",
    website: "alpha.example",
    firstName: "Ada",
    submissionId: "correction-1",
  });
  assert.equal(response.status, 200);
  advanceTime(6_000);
  response = await postContact(ip, {
    email: "correction@example.org",
    message: "Need help with a project.",
    phone: "+1 555 0100",
    company: "Alpha",
    website: "alpha.example",
    firstName: "Ada",
    submissionId: "correction-2",
  });
  assert.equal(response.status, 429);
  advanceTime(6_000);
  response = await postContact(ip, {
    email: "correction@example.org",
    message: "Need help with a project.",
    phone: "+1 555 0199",
    company: "Beta",
    website: "beta.example",
    firstName: "Grace",
    submissionId: "correction-3",
  });
  assert.equal(response.status, 200);
  assert.equal(submissionKeys(fake).length, 2);
  assert.equal(relayCalls().length, 4);
});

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
  assert.equal(relayCalls().length, 1);
  assert.match(slackText(slackCalls()[0]), /^\[MAIL-QUEUED\]\[PROD\]/);

  routeFetch();
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  const retries = relayCalls();
  assert.equal(retries.length, 2);
  assert.ok(retries.some((call) => call.json?.smtpAccount === "form"));
  assert.ok(retries.some((call) => call.json?.smtpAccount === "autoreply"));
});

test("failed notification with failed queue leaves no accepted submission", async () => {
  const fake = setWorkerEnv();
  const original = fake.binding.get("global");
  workerEnv.CONTACT_STATE = {
    idFromName: (name: string) => name,
    get: () => ({ ...original, enqueueJob: async () => ({ queued: false }) }),
  };
  routeFetch({
    relay: () => new Response("relay down", { status: 500 }),
  });
  const response = await postContact("198.51.100.43", {
    email: "lost@example.org",
    message: "Notification and queue are both unavailable.",
    submissionId: "lost-submission-1",
  });
  assert.equal(response.status, 502);
  assert.equal(submissionKeys(fake).length, 0);
  assert.equal(jobs(fake).length, 0);
});

test("missing auto-reply config leaves notification delivery and alerts separately", async () => {
  setWorkerEnv();
  const env = { ...BASE_ENV };
  delete env.MAIL_FROM_AUTOREPLY;
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php"))
      return new Response("OK", { status: 200 });
    if (call.url.includes("hooks.example.com"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const result = await handleContactMailFlow(
    mailFlowParams({ env, state: active.binding.get("global") }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.queued, false);
  assert.equal(relayCalls().length, 1);
  assert.equal(relayCalls()[0]?.json?.smtpAccount, "form");
  assert.equal(slackCalls().length, 1);
  assert.match(slackText(slackCalls()[0]), /^\[MAIL-FAIL\]\[PROD\]/);
  assert.match(slackText(slackCalls()[0]), /MAIL_FROM_AUTOREPLY/);
});

test("missing auto-reply config does not block notification queue fallback", async () => {
  const fake = setWorkerEnv();
  const env = { ...BASE_ENV };
  delete env.MAIL_FROM_AUTOREPLY;
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php"))
      return new Response("relay down", { status: 500 });
    if (call.url.includes("hooks.example.com"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const result = await handleContactMailFlow(
    mailFlowParams({ env, state: active.binding.get("global") }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.queued, true);
  assert.equal(jobs(fake).length, 1);
  assert.equal(jobs(fake)[0]?.kind, "notification");
  assert.equal(submissionKeys(fake).length, 1);
  assert.match(slackText(slackCalls()[0]), /^\[MAIL-QUEUED\]\[PROD\]/);
  assert.match(slackText(slackCalls()[0]), /auto-reply could not be queued/);
});

test("notification timeout fallback preserves acceptance and relay bodies", async () => {
  const fake = setWorkerEnv();
  mockFetch((call) => {
    if (call.url.endsWith("/sendmail.php")) {
      if (call.json?.smtpAccount === "form") {
        return Promise.reject(new DOMException("timed out", "AbortError"));
      }
      return new Response("OK", { status: 200 });
    }
    if (call.url.includes("hooks.example.com"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  const result = await handleContactMailFlow(
    mailFlowParams({
      state: active.binding.get("global"),
      acceptance: {
        submissionId: "retry-submission-1234",
        key: "rate-key-1234",
        fingerprint: "fingerprint-1234",
        digest: digestRecord(),
      },
    }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.queued, true);
  const queuedJobs = jobs(fake);
  assert.equal(queuedJobs.length, 2);
  const notification = queuedJobs.find((job) => job.kind === "notification");
  assert.ok(notification);
  const relay = (notification.relay ?? {}) as Record<string, unknown>;
  assert.equal(relay.submissionId, undefined);
  assert.equal(relay.digest, undefined);
  const stored = fake.kv.get("submission:retry-submission-1234") as
    { id?: string } | undefined;
  assert.equal(stored?.id, "retry-submission-1234");

  routeFetch();
  await fake.state.alarm();
  assert.equal(jobs(fake).length, 0);
  const retried = relayCalls();
  assert.equal(retried.length, 2);
  assert.ok(retried.some((call) => call.json?.smtpAccount === "autoreply"));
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
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.init?.signal instanceof AbortSignal));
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

test("weekly digest posts pending submissions once and clears their digest", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  const digest = digestRecord();
  const accepted = await fake.state.acceptSubmission({
    submissionId: "digest-1",
    key: "digest-key",
    fingerprint: "digest-fp",
    digest,
  });
  assert.equal(accepted.accepted, true);
  const due = nextWeeklyDigestAt(Date.now());
  advanceTime(due - Date.now() + 1_000);
  mockFetch((call) => {
    if (call.url.endsWith("/digest"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  await fake.state.alarm();
  const posted = digestCalls();
  assert.equal(posted.length, 1);
  assert.match(
    slackText(posted[0]),
    /^\*Weekly contact digest — 1 submission\*/,
  );
  assert.match(slackText(posted[0]), /Ada Lovelace/);
  const stored = fake.kv.get("submission:digest-1") as
    { digest?: unknown; digestPostedAt?: number | null } | undefined;
  assert.equal(stored?.digest, null);
  assert.ok(typeof stored?.digestPostedAt === "number");
  assert.ok((fake.kv.get("meta:nextDigestAt") as number) > Date.now());
});

test("main worker entrypoint exports the Durable Object and preserves Astro fetch", () => {
  const worker = readFileSync(path.resolve("src/worker.ts"), "utf8");
  const wrangler = readFileSync(path.resolve("wrangler.jsonc"), "utf8");
  assert.match(worker, /export \{ ContactState \}/);
  assert.match(worker, /handle\(request, env, ctx\)/);
  assert.match(wrangler, /"main": "\.\/src\/worker\.ts"/);
  assert.match(wrangler, /"name": "CONTACT_STATE"/);
  assert.match(wrangler, /"class_name": "ContactState"/);
  assert.match(wrangler, /"new_sqlite_classes": \["ContactState"\]/);
  assert.ok(!wrangler.includes("kv_namespaces"));
  assert.ok(!wrangler.includes("d1_databases"));
  assert.ok(!wrangler.includes("queues"));
  assert.ok(!wrangler.includes("nodejs_compat"));
});

test("contact code has no legacy relay queue or per-isolate limiter", () => {
  const contact = readFileSync(
    path.resolve("src/pages/api/contact.ts"),
    "utf8",
  );
  const store = readFileSync(path.resolve("src/lib/data/store.ts"), "utf8");
  const state = readFileSync(path.resolve("src/lib/contact/state.ts"), "utf8");
  assert.ok(!contact.includes("MAIL_QUEUE_URL"));
  assert.ok(!contact.includes("checkSubmissionLimits"));
  assert.ok(!store.includes("MAIL_QUEUE_URL"));
  assert.match(state, /transactionSync/);
  assert.equal(existsSync(path.resolve("workers/mail-queue.ts")), false);
  const formSource = readFileSync(
    path.resolve("src/components/home/contact/ContactForm.svelte"),
    "utf8",
  );
  const fieldsSource = readFileSync(
    path.resolve("src/components/home/contact/ContactFields.svelte"),
    "utf8",
  );
  assert.match(
    fieldsSource,
    /<noscript>[\s\S]*?name="subject"[\s\S]*?<\/noscript>/,
  );
  assert.match(formSource, /name="submissionId"/);
  assert.equal(
    en.contact.form.enableJavaScript,
    "Please enable JavaScript in your browser to submit this form.",
  );
  assert.equal(
    de.contact.form.enableJavaScript,
    "Bitte aktiviere JavaScript in deinem Browser, um dieses Formular abzusenden.",
  );
  const pkg = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    scripts?: Record<string, string>;
  };
  assert.equal(pkg.scripts?.["deploy:worker"], undefined);
  assert.equal(pkg.scripts?.["dev:worker"], undefined);
});

test("weekly digest posts every accepted entry across capped messages", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  const labels = Array.from(
    { length: 41 },
    (_, i) => `UniqueSubject-${String(i).padStart(3, "0")}-end`,
  );
  for (const [i, subject] of labels.entries()) {
    const { accepted } = await fake.state.acceptSubmission({
      submissionId: `bulk-${i}`,
      key: `key-${i}`,
      fingerprint: `fp-${i}`,
      digest: digestRecord({ subject, message: "x".repeat(145) }),
    });
    assert.equal(accepted, true);
  }
  advanceTime(nextWeeklyDigestAt(Date.now()) - Date.now() + 1_000);
  mockFetch((call) => {
    if (call.url.endsWith("/digest"))
      return new Response("ok", { status: 200 });
    throw new Error(`Unexpected fetch: ${call.url}`);
  });
  for (let i = 0; i < 10; i++) {
    await fake.state.alarm();
    const next = fake.alarmAt();
    if (next === null || next - Date.now() > 5 * 60_000) break;
    advanceTime(Math.max(0, next - Date.now()) + 10);
  }
  const texts = digestCalls().map(slackText);
  const missing = labels.filter(
    (label) => !texts.some((t) => t.includes(label)),
  );
  const cleared = submissionKeys(fake).filter(
    (k) => (fake.kv.get(k) as { digest: unknown }).digest === null,
  ).length;
  assert.equal(cleared, labels.length);
  assert.deepEqual(
    missing,
    [],
    `rendered ${labels.length - missing.length}/${labels.length}, cleared ${cleared}/${labels.length}`,
  );
  assert.ok(texts.length > 1);
  assert.ok(texts.every((t) => Buffer.byteLength(t) <= 9500));
  for (const label of labels)
    assert.equal(texts.filter((t) => t.includes(label)).length, 1);
});

test("failed overflow post keeps unsent records for the next alarm", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  for (let i = 0; i < 41; i++) {
    await fake.state.acceptSubmission({
      submissionId: `retry-${i}`,
      key: `retry-key-${i}`,
      fingerprint: `retry-fp-${i}`,
      digest: digestRecord({ subject: `Retry item ${i}.`, message: "" }),
    });
  }
  let post = 0;
  mockFetch((call) => {
    if (!call.url.endsWith("/digest"))
      throw new Error(`Unexpected fetch: ${call.url}`);
    post += 1;
    return new Response("mock", { status: post === 2 ? 503 : 200 });
  });
  const runAtAlarm = async () => {
    const next = fake.alarmAt();
    assert.ok(next !== null);
    advanceTime(Math.max(0, next - Date.now()) + 10);
    await fake.state.alarm();
  };
  await runAtAlarm();
  await runAtAlarm();
  assert.equal(post, 2);
  assert.ok((fake.kv.get("submission:retry-40") as { digest: unknown }).digest);
  await runAtAlarm();
  assert.equal(post, 3);
  assert.equal(
    (fake.kv.get("submission:retry-40") as { digest: unknown }).digest,
    null,
  );
  const texts = digestCalls().map(slackText);
  assert.equal(texts[1], texts[2]);
  assert.match(texts[2] ?? "", /Retry item 40\./);
});

test("blocklist matches host subdomains and explicit URLs in messages", () => {
  const config = parseBlocklist(
    JSON.stringify({
      domains: [
        "bad.example",
        "https://shop.other.example/path",
        "BÜCHER.example.",
        "spam.example",
      ],
    }),
  );
  const base: ContactFormSubmission = {
    firstName: "Real",
    lastName: "Person",
    email: "real@example.org",
    message: "I would like to discuss a project.",
    lang: "en",
  };
  const blocked = (patch: Partial<ContactFormSubmission>) =>
    isBlockedSubmission({ ...base, ...patch }, "198.51.100.20", config);

  assert.equal(blocked({ email: "user@mail.bad.example" }), true);
  assert.equal(blocked({ email: "user@bad.example." }), true);
  assert.equal(blocked({ email: "user@notbad.example" }), false);
  assert.equal(blocked({ website: "https://shop.bad.example/path" }), true);
  assert.equal(blocked({ website: "https://notbad.example" }), false);
  assert.equal(
    blocked({ message: "Visit https://shop.bad.example/path?q=1, today." }),
    true,
  );
  assert.equal(
    blocked({
      message:
        "See www.bad.example:8443/login and https://user:pass@mail.bad.example/x",
    }),
    true,
  );
  assert.equal(blocked({ message: "https://spam%2Eexample/path" }), true);
  assert.equal(
    blocked({ message: "Try https://bad.example.evil.test/path" }),
    false,
  );
  assert.equal(blocked({ message: "notbad.example only" }), false);
  assert.equal(blocked({ message: "https://sub.shop.other.example/x" }), true);
  assert.equal(blocked({ email: "u@mail.xn--bcher-kva.example" }), true);
  assert.equal(
    blocked({ message: "See https://shop.xn--bcher-kva.example/x" }),
    true,
  );
});

test("message patterns remain normalized substrings with high-precision synthetic text", () => {
  const config = parseBlocklist(
    JSON.stringify({
      messagePatterns: [
        "buy cheap backlinks",
        "buy fake passport",
        "guaranteed first page ranking",
      ],
    }),
  );
  const base: ContactFormSubmission = {
    firstName: "Real",
    lastName: "Person",
    email: "real@example.org",
    message: "I would like to discuss a project.",
    lang: "en",
  };
  const blocked = (message: string) =>
    isBlockedSubmission({ ...base, message }, "198.51.100.22", config);
  assert.equal(
    blocked(
      "We are preparing a campaign about backlinks and search rankings; can you help?",
    ),
    false,
  );
  assert.equal(
    blocked("A documentary team is investigating fake passport networks."),
    false,
  );
  assert.equal(blocked("Please BUY CHEAP BACKLINKS for my site"), true);
  assert.equal(blocked("Guaranteed   first page   ranking"), true);
  assert.equal(blocked("Need buy fake passport urgently"), true);
});

test("legacy website rules merge into the single domain bucket", () => {
  const config = parseBlocklist(
    JSON.stringify({
      domains: ["one.example"],
      websites: ["https://two.example/path"],
    }),
  );
  assert.deepEqual(config.domains, ["one.example", "two.example"]);
  assert.equal("websites" in config, false);
  const base: ContactFormSubmission = {
    firstName: "Real",
    lastName: "Person",
    email: "real@example.org",
    message: "I would like to discuss a project.",
    lang: "en",
  };
  assert.equal(
    isBlockedSubmission(
      { ...base, email: "user@sub.two.example" },
      "198.51.100.21",
      config,
    ),
    true,
  );
  assert.equal(
    isBlockedSubmission(
      { ...base, website: "https://two.example/path" },
      "198.51.100.21",
      config,
    ),
    true,
  );
});

test("disposable snapshot blocks subdomains while EMAIL_ALLOWLIST overrides it before manual rules", async () => {
  assert.equal(isDisposableDomain("mailinator.com"), true);
  assert.equal(isDisposableDomain("mail.mailinator.com"), true);
  assert.equal(isDisposableDomain("example.com"), false);
  assert.equal(isDisposableDomain("mailinator.com.evil.example"), false);
  assert.equal(
    isDisposableDomainWithEnv("sub.blocked.example", {
      DISPOSABLE_EXTRA: "blocked.example",
    }),
    true,
  );

  let fake = setWorkerEnv();
  routeFetch();
  let response = await postContact("203.0.113.40", {
    email: "person@sub.mailinator.com",
  });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
  assert.equal(submissionKeys(fake).length, 0);

  fake = setWorkerEnv({ EMAIL_ALLOWLIST: "ada@sub.mailinator.com" });
  routeFetch();
  response = await postContact("203.0.113.41", {
    email: "ada@sub.mailinator.com",
  });
  assert.equal(response.status, 200);
  assert.equal(submissionKeys(fake).length, 1);

  fake = setWorkerEnv({
    EMAIL_ALLOWLIST: "ada@sub.mailinator.com",
    CONTACT_BLOCKLIST: JSON.stringify({ domains: ["mailinator.com"] }),
  });
  routeFetch();
  response = await postContact("203.0.113.42", {
    email: "ada@sub.mailinator.com",
  });
  assert.equal(response.status, 400);
  assert.equal(submissionKeys(fake).length, 0);
});

test("contact-state export decodes a Durable Object SQLite export locally", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "contact-export-test-"));
  try {
    const sqlitePath = path.join(dir, "state.sqlite");
    const db = new DatabaseSync(sqlitePath);
    db.exec(
      "CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID",
    );
    const put = db.prepare("INSERT INTO _cf_KV (key, value) VALUES (?, ?)");
    put.run(
      "submission:one",
      serialize({
        id: "one",
        acceptedAt: 100,
        digest: digestRecord({ subject: "Local export test" }),
        digestPostedAt: null,
      }),
    );
    put.run(
      "job:two",
      serialize({
        id: "two",
        kind: "notification",
        state: "pending",
        attempts: 2,
        submissionId: "one",
        createdAt: 200,
        nextAttemptAt: 300,
        relay: { to: "owner@example.com", subject: "Notice" },
      }),
    );
    put.run("meta:nextDigestAt", serialize(12345));
    put.run("attempt:abc", serialize([1, 2]));
    db.close();

    const report = buildContactStateExport(sqlitePath, {
      worker: "amanssur-com",
      className: "ContactState",
      objectName: "global",
    });
    assert.match(report.warning, /personal data/i);
    assert.equal(report.totals.submissions, 1);
    assert.equal(report.totals.pendingDigest, 1);
    assert.equal(report.totals.jobs, 1);
    assert.equal(report.totals.pendingJobs, 1);
    assert.equal(report.counts.attemptBuckets, 1);
    assert.equal(report.meta.nextDigestAt, 12345);
    assert.equal(report.submissions[0]?.digest?.subject, "Local export test");
    assert.equal(report.jobs[0]?.attempts, 2);
    assert.equal(report.jobs[0]?.relay?.subject, "Notice");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("blocklist tooling uses the tracked private-folder commands", () => {
  const pkg = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    scripts?: Record<string, string>;
  };
  assert.equal(pkg.scripts?.blocklist, "node scripts/contact/blocklist.mjs");
  assert.equal(
    pkg.scripts?.["blocklist:push"],
    "node scripts/contact/blocklist.mjs --push",
  );
  assert.match(
    readFileSync(path.resolve(".gitignore"), "utf8"),
    /^\/\.blocklist\/$/m,
  );
  assert.ok(existsSync(path.resolve("scripts/contact/blocklist.mjs")));
});
