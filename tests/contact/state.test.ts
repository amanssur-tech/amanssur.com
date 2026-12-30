import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeContactState } from "./fake-state";
import {
  cutUtf8,
  formatWeeklyDigest,
  nextWeeklyDigestAt,
  truncateDigestText,
} from "../../src/lib/contact/digest";
import {
  BASE_ENV,
  advanceTime,
  digestCalls,
  digestRecord,
  installContactHarness,
  jobs,
  mockFetch,
  slackText,
  submissionKeys,
} from "./test-harness";

installContactHarness();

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

test("submission reservations block overlapping retries and expire", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  const digest = digestRecord();
  const id = "reserved-submission-1";
  const first = await fake.state.reserveSubmission(
    "reserved-key",
    "reserved-fp",
    id,
  );
  assert.equal(first.status, "allowed");
  assert.ok(first.status === "allowed" && first.leaseToken);

  const overlapping = await fake.state.reserveSubmission(
    "reserved-key",
    "reserved-fp",
    id,
  );
  assert.equal(overlapping.status, "in_progress");
  assert.ok(overlapping.status === "in_progress" && overlapping.retryAfter > 0);

  await fake.state.releaseSubmission(id, "wrong-lease-token");
  assert.equal(
    (await fake.state.reserveSubmission("reserved-key", "reserved-fp", id))
      .status,
    "in_progress",
  );
  await fake.state.releaseSubmission(
    id,
    first.status === "allowed" ? first.leaseToken : undefined,
  );
  advanceTime(5_001);
  const reclaimed = await fake.state.reserveSubmission(
    "reserved-key",
    "reserved-fp",
    id,
  );
  assert.equal(reclaimed.status, "allowed");
  assert.ok(
    reclaimed.status === "allowed" &&
      reclaimed.leaseToken &&
      reclaimed.leaseToken !== first.leaseToken,
  );

  const accepted = await fake.state.acceptSubmission({
    submissionId: id,
    key: "reserved-key",
    fingerprint: "reserved-fp",
    digest,
    ...(reclaimed.status === "allowed" && reclaimed.leaseToken
      ? { leaseToken: reclaimed.leaseToken }
      : {}),
  });
  assert.equal(accepted.accepted, true);
  assert.equal(
    [...fake.kv.keys()].some((key) => key.startsWith("reservation:")),
    false,
  );

  const expiringId = "expiring-submission-1";
  const expiring = await fake.state.reserveSubmission(
    "expiring-key",
    "expiring-fp",
    expiringId,
  );
  assert.equal(expiring.status, "allowed");
  advanceTime(120_001);
  assert.equal(
    (
      await fake.state.reserveSubmission(
        "expiring-key",
        "expiring-fp",
        expiringId,
      )
    ).status,
    "allowed",
  );
});

test("acceptance and outbox jobs commit atomically without duplicate work", async () => {
  const fake = createFakeContactState({ ...BASE_ENV });
  const acceptance = {
    submissionId: "outbox-submission-1",
    key: "outbox-key",
    fingerprint: "outbox-fp",
    digest: digestRecord({ subject: "Outbox" }),
  };
  const outboxJobs = [
    {
      kind: "notification" as const,
      relay: { smtpAccount: "form", to: "owner@example.org", subject: "N" },
    },
    {
      kind: "autoreply" as const,
      relay: { smtpAccount: "autoreply", to: "ada@example.org", subject: "A" },
    },
  ];
  const first = await fake.state.acceptSubmissionWithJobs({
    acceptance,
    jobs: outboxJobs,
  });
  assert.deepEqual(first, { accepted: true, existing: false, jobCount: 2 });
  assert.equal(submissionKeys(fake).length, 1);
  assert.equal(jobs(fake).length, 2);
  assert.ok(
    jobs(fake).every((job) => job.submissionId === "outbox-submission-1"),
  );

  const duplicate = await fake.state.acceptSubmissionWithJobs({
    acceptance,
    jobs: outboxJobs,
  });
  assert.deepEqual(duplicate, { accepted: true, existing: true, jobCount: 0 });
  assert.equal(jobs(fake).length, 2);
  assert.equal(submissionKeys(fake).length, 1);

  const quotaState = createFakeContactState({ ...BASE_ENV });
  const now = Date.now();
  quotaState.kv.set("accepted:outbox-quota-key", [
    now - 30_000,
    now - 20_000,
    now - 10_000,
  ]);
  const quotaRefused = await quotaState.state.acceptSubmissionWithJobs({
    acceptance: {
      ...acceptance,
      submissionId: "outbox-quota-refused-1",
      key: "outbox-quota-key",
    },
    jobs: outboxJobs,
  });
  assert.deepEqual(quotaRefused, {
    accepted: false,
    existing: false,
    jobCount: 0,
  });
  assert.equal(submissionKeys(quotaState).length, 0);
  assert.equal(jobs(quotaState).length, 0);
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
