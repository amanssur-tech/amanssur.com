// Read a Cloudflare Durable Object SQLite export locally and turn its KV
// entries into a structured, owner-readable JSON document. No network calls.
import { DatabaseSync } from "node:sqlite";
import v8 from "node:v8";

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
    const other = [];
    const counts = {
      attemptBuckets: 0,
      acceptedBuckets: 0,
      rateBuckets: 0,
      duplicateEntries: 0,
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
          relay: record.relay ?? null,
        });
      } else if (key === "meta:nextDigestAt") {
        meta.nextDigestAt = asNumberOrNull(value);
      } else if (key === "meta:nextHealthCheckAt") {
        meta.nextHealthCheckAt = asNumberOrNull(value);
      } else if (key === "meta:lastCleanupAt") {
        meta.lastCleanupAt = asNumberOrNull(value);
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

    return {
      generatedAt: new Date().toISOString(),
      warning: WARNING,
      source,
      totals: {
        submissions: submissions.length,
        pendingDigest: submissions.filter(
          (record) => record.digest !== null && record.digestPostedAt === null,
        ).length,
        jobs: jobs.length,
        pendingJobs: jobs.filter((job) => job.state === "pending").length,
        sendingJobs: jobs.filter((job) => job.state === "sending").length,
      },
      counts,
      meta,
      submissions,
      jobs,
      other,
    };
  } finally {
    db.close();
  }
}
