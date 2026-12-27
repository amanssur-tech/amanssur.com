import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advanceTime,
  decisions,
  getCalls,
  getConsoleEvents,
  installContactHarness,
  jobs,
  jsonResponse,
  postContact,
  relayCalls,
  routeFetch,
  setWorkerEnv,
  submissionKeys,
} from "./test-harness";

installContactHarness();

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
    !getConsoleEvents().some((event) => event.text.includes("ada@example.org")),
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
  assert.equal(getCalls().length, 0);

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
  assert.equal(getCalls().length, 0);

  response = await postContact("203.0.113.14", { contactGuard: "filled" });
  assert.equal(response.status, 400);
  assert.equal(getCalls().length, 0);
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

  const htmlResponse = await postContact(
    "203.0.113.18",
    { firstName: "   ", lang: "fa-AF" },
    { accept: "text/html" },
  );
  assert.equal(htmlResponse.status, 429);
  assert.match(htmlResponse.headers.get("content-type") ?? "", /text\/html/);
  assert.ok(Number(htmlResponse.headers.get("retry-after")) > 0);
  const html = await htmlResponse.text();
  assert.match(html, /^<!doctype html><html lang="fa-AF" dir="rtl">/);
  assert.match(html, /<title>تماس<\/title>/);
  assert.match(html, /بازگشت به صفحه/);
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
  assert.equal(getCalls().length, 0);

  response = await postContact("203.0.113.19", {
    reason: "other",
    subject: "",
  });
  assert.equal(response.status, 400);
  payload = (await response.json()) as { errors?: Record<string, string> };
  assert.equal(payload.errors?.subject, "required");
  assert.equal(getCalls().length, 0);

  response = await postContact("203.0.113.20", { contactGuard: "filled" });
  assert.equal(response.status, 400);
  const body = await response.text();
  assert.equal(body.includes("contactGuard"), false);
  assert.equal(getCalls().length, 0);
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
  assert.equal(getCalls().length, 0);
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
