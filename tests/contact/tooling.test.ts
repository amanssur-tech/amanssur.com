import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { serialize } from "node:v8";
import { buildContactStateExport } from "../../scripts/contact/export-state.mjs";
import en from "../../src/lib/i18n/en";
import de from "../../src/lib/i18n/de";
import { digestRecord } from "./test-harness";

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
  const mailer = readFileSync(path.resolve("src/lib/mail/mailer.ts"), "utf8");
  const state = readFileSync(path.resolve("src/lib/contact/state.ts"), "utf8");
  assert.ok(!contact.includes("MAIL_QUEUE_URL"));
  assert.ok(!contact.includes("checkSubmissionLimits"));
  assert.ok(!mailer.includes("MAIL_QUEUE_URL"));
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
        lastError: "relay down",
        lastFailedAt: 250,
        relay: { to: "owner@example.com", subject: "Notice" },
      }),
    );
    put.run("meta:nextDigestAt", serialize(12345));
    put.run("attempt:abc", serialize([1, 2]));
    put.run(
      "reservation:active",
      serialize({
        id: "active-reservation",
        leaseToken: "private-lease-token",
        createdAt: 100,
        leaseUntil: Date.now() + 60_000,
      }),
    );
    put.run(
      "reservation:expired",
      serialize({
        id: "expired-reservation",
        leaseToken: "private-lease-token",
        createdAt: 100,
        leaseUntil: Date.now() - 1_000,
      }),
    );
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
    assert.equal(report.counts.reservationEntries, 2);
    assert.equal(report.meta.nextDigestAt, 12345);
    assert.equal(report.health?.activeReservations, 1);
    assert.equal(report.health?.pendingJobs, 1);
    assert.equal(report.health?.pendingDigest, 1);
    assert.ok(
      typeof report.health?.oldestPendingJobAgeMs === "number" &&
        report.health.oldestPendingJobAgeMs >= 0,
    );
    assert.deepEqual(
      report.reservations?.map((reservation) => reservation.submissionId),
      ["active-reservation", "expired-reservation"],
    );
    assert.equal(JSON.stringify(report).includes("private-lease-token"), false);
    assert.equal(report.submissions[0]?.digest?.subject, "Local export test");
    assert.equal(report.jobs[0]?.attempts, 2);
    assert.equal(report.jobs[0]?.lastError, "relay down");
    assert.equal(report.jobs[0]?.lastFailedAt, 250);
    assert.equal(report.jobs[0]?.relay?.subject, "Notice");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("contact-state export CLI writes private reports and rejects unusable inputs", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "contact-export-cli-"));
  try {
    const sqlitePath = path.join(dir, "input.sqlite");
    const db = new DatabaseSync(sqlitePath);
    db.exec(
      "CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID",
    );
    db.prepare("INSERT INTO _cf_KV (key, value) VALUES (?, ?)").run(
      "meta:lastCleanupAt",
      serialize(123),
    );
    db.close();
    const script = path.resolve("scripts/contact/export-state.mjs");
    const outputPath = path.join(dir, "private", "nested", "report.json");
    let result = spawnSync(
      process.execPath,
      [script, "--input", sqlitePath, "--output", outputPath],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(outputPath));
    assert.equal(statSync(outputPath).mode & 0o077, 0);
    assert.equal(statSync(path.dirname(outputPath)).mode & 0o077, 0);
    const report = JSON.parse(readFileSync(outputPath, "utf8")) as {
      meta?: { lastCleanupAt?: number };
      warning?: string;
      health?: { activeReservations?: number; pendingJobs?: number };
    };
    assert.equal(report.meta?.lastCleanupAt, 123);
    assert.match(report.warning ?? "", /personal data/i);
    assert.equal(report.health?.activeReservations, 0);
    assert.equal(report.health?.pendingJobs, 0);

    result = spawnSync(
      process.execPath,
      [
        script,
        "--input",
        path.join(dir, "missing.sqlite"),
        "--output",
        outputPath,
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Input file not found/);

    result = spawnSync(process.execPath, [script, "--unknown"], {
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unknown option/);

    const invalidPath = path.join(dir, "invalid.sqlite");
    const invalidDb = new DatabaseSync(invalidPath);
    invalidDb.exec("CREATE TABLE other (key TEXT PRIMARY KEY)");
    invalidDb.close();
    const invalidOutput = path.join(dir, "invalid.json");
    result = spawnSync(
      process.execPath,
      [script, "--input", invalidPath, "--output", invalidOutput],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing the _cf_KV table/);
    assert.equal(existsSync(invalidOutput), false);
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

test("disposable snapshot management is not part of build, test or CI setup", () => {
  const pkg = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.build, "astro build");
  assert.equal(pkg.scripts?.["disposable:update"], undefined);
  assert.equal(
    existsSync(path.resolve("scripts/contact/update-disposable-domains.mjs")),
    false,
  );
  assert.equal(
    existsSync(path.resolve("src/lib/antispam/disposable-domains.ts")),
    false,
  );
  assert.ok(
    !readFileSync(path.resolve(".github/workflows/ci.yml"), "utf8").includes(
      "disposable:update",
    ),
  );
  assert.ok(
    !readFileSync(path.resolve(".gitignore"), "utf8").includes(
      "disposable-domains",
    ),
  );
});
