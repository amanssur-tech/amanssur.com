import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isDisposableDomain,
  isDisposableDomainWithExtra,
} from "../../src/lib/antispam/disposable";
import {
  isBlockedSubmission,
  parseBlocklist,
} from "../../src/lib/contact/blocklist";
import type { ContactFormSubmission } from "../../src/lib/mail/types";
import {
  getCalls,
  installContactHarness,
  postContact,
  routeFetch,
  setWorkerEnv,
  submissionKeys,
} from "./test-harness";

installContactHarness();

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

test("DISPOSABLE_EXTRA remains an optional private route override", async () => {
  const fake = setWorkerEnv({ DISPOSABLE_EXTRA: "blocked.example" });
  routeFetch();
  const response = await postContact("203.0.113.43", {
    email: "person@sub.blocked.example",
  });
  assert.equal(response.status, 400);
  assert.equal(getCalls().length, 0);
  assert.equal(submissionKeys(fake).length, 0);
});

test("disposable snapshot blocks subdomains while EMAIL_ALLOWLIST overrides it before manual rules", async () => {
  const rules = new Set(["mailinator.com"]);
  assert.equal(isDisposableDomain("mailinator.com", rules), true);
  assert.equal(isDisposableDomain("mail.mailinator.com", rules), true);
  assert.equal(isDisposableDomain("example.com", rules), false);
  assert.equal(isDisposableDomain("mailinator.com.evil.example", rules), false);
  assert.equal(
    isDisposableDomainWithExtra(
      "sub.blocked.example",
      new Set(),
      "blocked.example",
    ),
    true,
  );

  let fake = setWorkerEnv();
  routeFetch();
  let response = await postContact("203.0.113.40", {
    email: "person@sub.mailinator.com",
  });
  assert.equal(response.status, 400);
  assert.equal(getCalls().length, 0);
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
