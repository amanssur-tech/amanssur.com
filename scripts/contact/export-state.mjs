#!/usr/bin/env node
// Export the singleton contact Durable Object directly from Cloudflare into a
// local SQLite file, then decode it into a JSON report without any public URL.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import v8 from "node:v8";

const DEFAULT_WORKER = "amanssur-com";
const DEFAULT_CLASS = "ContactState";
const DEFAULT_OBJECT = "global";
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const DEFAULT_EXPORT_DIR = path.join(ROOT, ".contact-exports");
const WARNING =
  "Exported contact state contains personal data; keep exports in an ignored or local location and delete them when no longer needed.";

function decodeValue(value, key) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  try {
    return v8.deserialize(bytes);
  } catch {
    throw new Error(
      `Could not decode the stored value for ${key.split(":")[0]}:${String(key).slice(key.indexOf(":") + 1, key.indexOf(":") + 9)}`,
    );
  }
}

function asNumberOrNull(value) {
  return typeof value === "number" ? value : null;
}

// Read a Cloudflare Durable Object SQLite export locally and turn its KV
// entries into a structured, owner-readable JSON document. No network calls.
export function buildContactStateExport(sqlitePath, source = {}) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_cf_KV'",
      )
      .get();
    if (!table) {
      throw new Error(
        "Not a Durable Object SQLite export: missing the _cf_KV table",
      );
    }
    const rows = db.prepare("SELECT key, value FROM _cf_KV ORDER BY key").all();
    const submissions = [];
    const jobs = [];
    const reservations = [];
    const other = [];
    const counts = {
      attemptBuckets: 0,
      acceptedBuckets: 0,
      rateBuckets: 0,
      duplicateEntries: 0,
      reservationEntries: 0,
    };
    const meta = {
      nextDigestAt: null,
      nextHealthCheckAt: null,
      lastCleanupAt: null,
    };

    for (const row of rows) {
      const key = String(row.key);
      const value = decodeValue(row.value, key);
      if (key.startsWith("submission:")) {
        const record = value && typeof value === "object" ? value : {};
        submissions.push({
          submissionId: record.id ?? key.slice("submission:".length),
          acceptedAt: asNumberOrNull(record.acceptedAt),
          digestPostedAt: asNumberOrNull(record.digestPostedAt),
          digest: record.digest ?? null,
        });
      } else if (key.startsWith("job:")) {
        const record = value && typeof value === "object" ? value : {};
        jobs.push({
          jobId: record.id ?? key.slice("job:".length),
          kind: record.kind ?? null,
          state: record.state ?? null,
          attempts: typeof record.attempts === "number" ? record.attempts : 0,
          submissionId: record.submissionId ?? null,
          createdAt: asNumberOrNull(record.createdAt),
          nextAttemptAt: asNumberOrNull(record.nextAttemptAt),
          leaseUntil: asNumberOrNull(record.leaseUntil),
          lastError: record.lastError ?? null,
          lastFailedAt: asNumberOrNull(record.lastFailedAt),
          relay: record.relay ?? null,
        });
      } else if (key === "meta:nextDigestAt") {
        meta.nextDigestAt = asNumberOrNull(value);
      } else if (key === "meta:nextHealthCheckAt") {
        meta.nextHealthCheckAt = asNumberOrNull(value);
      } else if (key === "meta:lastCleanupAt") {
        meta.lastCleanupAt = asNumberOrNull(value);
      } else if (key.startsWith("reservation:")) {
        counts.reservationEntries += 1;
        const record = value && typeof value === "object" ? value : {};
        reservations.push({
          submissionId: record.id ?? key.slice("reservation:".length),
          createdAt: asNumberOrNull(record.createdAt),
          leaseUntil: asNumberOrNull(record.leaseUntil),
        });
      } else if (key.startsWith("attempt:")) {
        counts.attemptBuckets += 1;
      } else if (key.startsWith("accepted:")) {
        counts.acceptedBuckets += 1;
      } else if (key.startsWith("rate:")) {
        counts.rateBuckets += 1;
      } else if (key.startsWith("dup:")) {
        counts.duplicateEntries += 1;
      } else {
        other.push({ key, value });
      }
    }

    const pendingDigestCount = submissions.filter(
      (record) => record.digest !== null && record.digestPostedAt === null,
    ).length;
    const pendingJobs = jobs.filter((job) => job.state === "pending");
    const sendingJobs = jobs.filter((job) => job.state === "sending");
    const now = Date.now();
    const activeReservations = reservations.filter(
      (reservation) =>
        typeof reservation.leaseUntil === "number" &&
        reservation.leaseUntil > now,
    ).length;
    const oldestWaitingAt = pendingJobs.reduce((oldest, job) => {
      if (typeof job.createdAt !== "number") return oldest;
      return oldest === null || job.createdAt < oldest ? job.createdAt : oldest;
    }, null);
    return {
      generatedAt: new Date(now).toISOString(),
      warning: WARNING,
      source,
      totals: {
        submissions: submissions.length,
        pendingDigest: pendingDigestCount,
        jobs: jobs.length,
        pendingJobs: pendingJobs.length,
        sendingJobs: sendingJobs.length,
      },
      health: {
        pendingDigest: pendingDigestCount,
        pendingJobs: pendingJobs.length,
        sendingJobs: sendingJobs.length,
        oldestPendingJobAgeMs:
          oldestWaitingAt === null ? null : Math.max(0, now - oldestWaitingAt),
        activeReservations,
        nextDigestAt: meta.nextDigestAt,
        nextHealthCheckAt: meta.nextHealthCheckAt,
        lastCleanupAt: meta.lastCleanupAt,
      },
      counts,
      meta,
      submissions,
      jobs,
      reservations,
      other,
    };
  } finally {
    db.close();
  }
}

function defaultOutputPath() {
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  return path.join(DEFAULT_EXPORT_DIR, `contact-state-${stamp}.json`);
}

function usage() {
  console.log(`Usage:
  pnpm export:contact-state
  pnpm export:contact-state --output <file.json>
  pnpm export:contact-state --input <cloudflare-export.sqlite> --output <file.json>

Downloads the contact Durable Object SQLite database with:
  cf durable-objects export --worker <worker> --class <class> --name <object> --output <sqlite>

Options:
  --output <file>       JSON report destination (default: .contact-exports/contact-state-<timestamp>.json)
  --input <file>        Decode an already exported SQLite file instead of calling cf
  --sqlite-output <file> Keep the downloaded SQLite database at this path
  --worker <name>       Worker name (default: ${DEFAULT_WORKER})
  --class <name>        Durable Object class (default: ${DEFAULT_CLASS})
  --object-name <name>  Durable Object name (default: ${DEFAULT_OBJECT})
  --help                Show this help

The default folder is git-ignored and created on demand. The output contains
personal data from contact submissions; delete it when no longer needed.`);
}

function parseArgs(argv) {
  const options = {
    output: "",
    input: "",
    sqliteOutput: "",
    worker: DEFAULT_WORKER,
    className: DEFAULT_CLASS,
    objectName: DEFAULT_OBJECT,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (!value || value.startsWith("--"))
        throw new Error(`${arg} requires a value`);
      i += 1;
      return value;
    };
    switch (arg) {
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--output":
        options.output = next();
        break;
      case "--input":
        options.input = next();
        break;
      case "--sqlite-output":
        options.sqliteOutput = next();
        break;
      case "--worker":
        options.worker = next();
        break;
      case "--class":
        options.className = next();
        break;
      case "--object-name":
        options.objectName = next();
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    usage();
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    usage();
    return;
  }
  const usedDefaultOutput = !options.output;
  if (!options.output) {
    options.output = defaultOutputPath();
  }

  let tempDir = null;
  let sqlitePath = options.input;
  try {
    if (!sqlitePath) {
      if (options.sqliteOutput) {
        sqlitePath = options.sqliteOutput;
        mkdirSync(path.dirname(path.resolve(sqlitePath)), { recursive: true });
      } else {
        tempDir = mkdtempSync(path.join(os.tmpdir(), "export-state-"));
        sqlitePath = path.join(tempDir, "contact-state.sqlite");
      }
      const result = spawnSync(
        "cf",
        [
          "durable-objects",
          "export",
          "--worker",
          options.worker,
          "--class",
          options.className,
          "--name",
          options.objectName,
          "--output",
          sqlitePath,
        ],
        { stdio: "inherit" },
      );
      if (result.error) {
        console.error(`Could not run cf: ${result.error.message}`);
        console.error(
          "Use --input with an exported SQLite file, or update the Cloudflare CLI so `cf durable-objects export` is available.",
        );
        process.exitCode = 1;
        return;
      }
      if (result.status !== 0 || !existsSync(sqlitePath)) {
        console.error(
          "Cloudflare export failed. If `cf durable-objects export` is unavailable, update cf or pass an already exported file with --input.",
        );
        process.exitCode = 1;
        return;
      }
    } else if (!existsSync(sqlitePath)) {
      console.error(`Input file not found: ${sqlitePath}`);
      process.exitCode = 1;
      return;
    }

    const report = buildContactStateExport(sqlitePath, {
      worker: options.worker,
      className: options.className,
      objectName: options.objectName,
    });
    const outputPath = path.resolve(options.output);
    mkdirSync(path.dirname(outputPath), { recursive: true, mode: 0o700 });
    if (
      !options.input &&
      options.sqliteOutput &&
      outputPath === path.resolve(sqlitePath)
    ) {
      console.error("--output must differ from --sqlite-output");
      process.exitCode = 1;
      return;
    }
    if (usedDefaultOutput) chmodSync(path.dirname(outputPath), 0o700);
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, {
      mode: 0o600,
    });
    chmodSync(outputPath, 0o600);
    console.log(`Wrote ${outputPath}`);
    console.log(
      `Submissions: ${report.totals.submissions} (pending digest: ${report.totals.pendingDigest}); jobs: ${report.totals.jobs} (pending: ${report.totals.pendingJobs}, sending: ${report.totals.sendingJobs})`,
    );
    console.log(
      "The export contains personal data; keep it local/ignored and delete it when no longer needed.",
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
