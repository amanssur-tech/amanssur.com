import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DisposableSnapshotError,
  fetchDisposableSnapshot,
  parseDisposableSnapshot,
  parseStoredDisposableSnapshot,
} from "../../src/lib/antispam/disposable";

function snapshot(count = 120): string {
  return [
    "# synthetic disposable list",
    "",
    ...Array.from(
      { length: count },
      (_, index) => `DOMAIN-${String(index).padStart(3, "0")}.Example`,
    ),
  ].join("\n");
}

test("disposable snapshot parser validates, normalizes, deduplicates and sorts", () => {
  const parsed = parseDisposableSnapshot(
    [
      "! comment",
      " *.Mailinator.com ",
      "domain-1.example",
      "DOMAIN-1.example",
      "",
      "domain-0.example",
    ].join("\n"),
    { minDomains: 2 },
  );
  assert.equal(parsed.count, 3);
  assert.equal(parsed.skipped, 1);
  assert.equal(
    parsed.domains,
    ["domain-0.example", "domain-1.example", "mailinator.com"].join("\n"),
  );
  assert.deepEqual(
    [...parseStoredDisposableSnapshot(parsed.domains)!],
    ["domain-0.example", "domain-1.example", "mailinator.com"],
  );
  assert.equal(parseStoredDisposableSnapshot("bad domain"), null);
  assert.equal(parseStoredDisposableSnapshot(""), null);
});

test("disposable snapshot parser rejects malformed, tiny, oversized and collapsing lists", () => {
  assert.throws(
    () => parseDisposableSnapshot("not a domain", { minDomains: 1 }),
    DisposableSnapshotError,
  );
  assert.throws(
    () => parseDisposableSnapshot(snapshot(100), { minDomains: 120 }),
    DisposableSnapshotError,
  );
  assert.throws(
    () => parseDisposableSnapshot(snapshot(120), { maxDomains: 100 }),
    DisposableSnapshotError,
  );
  assert.throws(
    () =>
      parseDisposableSnapshot(snapshot(120), {
        minDomains: 1,
        maxBytes: 100,
      }),
    DisposableSnapshotError,
  );
  assert.throws(
    () =>
      parseDisposableSnapshot(snapshot(120), {
        minDomains: 50,
        previousCount: 400,
      }),
    DisposableSnapshotError,
  );
});

test("disposable snapshot fetch retries bounded failures before accepting a valid list", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    if (calls === 1) return new Response("unavailable", { status: 503 });
    if (calls === 2) throw new Error("network down");
    return new Response(snapshot(), { status: 200 });
  }) as typeof fetch;

  const parsed = await fetchDisposableSnapshot({
    fetchImpl,
    attempts: 3,
    retryDelayMs: 0,
    timeoutMs: 500,
  });
  assert.equal(calls, 3);
  assert.equal(parsed.count, 120);
});

test("disposable snapshot fetch enforces timeout, response bounds and validation", async () => {
  const stalledFetch = (() =>
    new Promise<Response>(() => undefined)) as typeof fetch;
  const started = Date.now();
  await assert.rejects(
    fetchDisposableSnapshot({
      fetchImpl: stalledFetch,
      attempts: 1,
      timeoutMs: 25,
      retryDelayMs: 0,
    }),
    /timed out/,
  );
  assert.ok(Date.now() - started < 500);

  const oversizedFetch = (async () =>
    new Response("x".repeat(600 * 1024), {
      status: 200,
    })) as typeof fetch;
  await assert.rejects(
    fetchDisposableSnapshot({
      fetchImpl: oversizedFetch,
      attempts: 1,
      retryDelayMs: 0,
    }),
    /exceeds/,
  );

  const invalidFetch = (async () =>
    new Response("not a domain", { status: 200 })) as typeof fetch;
  await assert.rejects(
    fetchDisposableSnapshot({
      fetchImpl: invalidFetch,
      attempts: 1,
      minDomains: 1,
      retryDelayMs: 0,
    }),
    /invalid disposable-domain entry/,
  );
});
