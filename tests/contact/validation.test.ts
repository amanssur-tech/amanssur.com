import { test } from "node:test";
import assert from "node:assert/strict";
import { isDisposableDomainWithExtra } from "../../src/lib/antispam/disposable";
import {
  parseAndValidate,
  submissionFingerprint,
} from "../../src/lib/contact/schema";
import { normalizePhone } from "../../src/lib/contact/transform";
import type { ContactFormSubmission } from "../../src/lib/mail/types";
import {
  contactForm,
  getConsoleEvents,
  installContactHarness,
} from "./test-harness";

installContactHarness();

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

test("contact validation accepts the canonical Persian locale only", () => {
  assert.equal(parseAndValidate(contactForm({ lang: "fa-AF" })).lang, "fa-AF");
  assert.throws(() => parseAndValidate(contactForm({ lang: "fa-IR" })));
  assert.throws(() => parseAndValidate(contactForm({ lang: "prs" })));
});

test("phone normalization accepts common international separators", () => {
  assert.equal(normalizePhone("+49 (0) 171-1234567"), "+4901711234567");
  assert.equal(normalizePhone("+1 555 0100"), "+15550100");
  assert.equal(normalizePhone("(555) 123-4567"), "5551234567");
  assert.equal(normalizePhone("(+49) 171 1234567"), "+491711234567");
  assert.equal(normalizePhone("no digits"), undefined);
});

test("optional disposable-domain lookup does not warn", () => {
  assert.equal(isDisposableDomainWithExtra("example.com", new Set()), false);
  assert.equal(
    isDisposableDomainWithExtra(
      "sub.blocked.example",
      new Set(),
      "blocked.example",
    ),
    true,
  );
  assert.ok(
    !getConsoleEvents().some((event) => event.text.includes("[schema.env]")),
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
