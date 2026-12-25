import { afterEach, beforeEach } from "node:test";
import { env as workerEnv } from "./worker-env";
import { createFakeContactState, type FakeContactState } from "./fake-state";
import { POST } from "../../src/pages/api/contact";
import { handleContactMailFlow } from "../../src/lib/mail/mailer";
import type { SubmissionDigest } from "../../src/lib/mail/types";

export type FetchCall = {
  url: string;
  init: RequestInit | undefined;
  json: Record<string, unknown> | undefined;
};

export type FetchOverride = (call: FetchCall) => Response | Promise<Response>;

export type RouteFetchOverrides = {
  siteverify?: FetchOverride;
  relay?: FetchOverride;
  slack?: FetchOverride;
};

export const BASE_ENV: Record<string, string> = {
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
let active: FakeContactState | undefined;

export function advanceTime(ms: number): void {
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

export function mockFetch(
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

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function routeFetch(overrides: RouteFetchOverrides = {}): void {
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

export function setWorkerEnv(
  overrides: Record<string, string> = {},
): FakeContactState {
  for (const key of Object.keys(workerEnv)) delete workerEnv[key];
  Object.assign(workerEnv, BASE_ENV, overrides);
  active = createFakeContactState({ ...BASE_ENV, ...overrides });
  workerEnv.CONTACT_STATE = active.binding;
  return active;
}

export function contactValues(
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

export function contactForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(contactValues(overrides))) {
    form.set(key, value);
  }
  return form;
}

export async function postContact(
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

export function relayCalls(): FetchCall[] {
  return calls.filter((call) => call.url.endsWith("/sendmail.php"));
}

export function slackCalls(): FetchCall[] {
  return calls.filter((call) => call.url.includes("hooks.example.com"));
}

export function digestCalls(): FetchCall[] {
  return calls.filter((call) => call.url.endsWith("/digest"));
}

export function decisions(): Record<string, unknown>[] {
  return consoleEvents
    .filter((event) => event.text.includes("[contact-decision]"))
    .map((event) => {
      const start = event.text.indexOf("{");
      return JSON.parse(event.text.slice(start)) as Record<string, unknown>;
    });
}

export function slackText(call: FetchCall | undefined): string {
  return String((call?.json as { text?: unknown } | undefined)?.text ?? "");
}

export function digestRecord(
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

export function jobs(fake: FakeContactState): Array<Record<string, unknown>> {
  return [...fake.kv.entries()]
    .filter(([key]) => key.startsWith("job:"))
    .map(([, value]) => value as Record<string, unknown>);
}

export function submissionKeys(fake: FakeContactState): string[] {
  return [...fake.kv.keys()].filter((key) => key.startsWith("submission:"));
}

export function mailFlowParams(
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
    state: getActive().binding.get("global"),
    acceptance: {
      submissionId: "test-submission-1234",
      key: "rate-key-1234",
      fingerprint: "fingerprint-1234",
      digest,
    },
    ...overrides,
  };
}

export function getCalls(): FetchCall[] {
  return calls;
}

export function getConsoleEvents(): { level: string; text: string }[] {
  return consoleEvents;
}

export function getActive(): FakeContactState {
  if (!active) throw new Error("contact test worker env is not initialized");
  return active;
}

let harnessInstalled = false;

export function installContactHarness(): void {
  if (harnessInstalled) return;
  harnessInstalled = true;

  beforeEach(() => {
    calls = [];
    consoleEvents = [];
    timeShiftMs = 0;
    active = undefined;
    Date.now = () => realDateNow() + timeShiftMs;
    captureConsole();
  });

  afterEach(() => {
    restoreConsole();
    Date.now = realDateNow;
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(workerEnv)) delete workerEnv[key];
  });
}
