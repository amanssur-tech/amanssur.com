// Digest formatting and weekly timing shared by the Durable Object digest alarm.
import type { SubmissionDigest } from "@/lib/mail/types";

const MAX_DIGEST_TEXT_BYTES = 9500;
const MAX_DIGEST_RECORDS = 40;
const DIGEST_TIME_ZONE = "Europe/Berlin";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function byteLength(value: string): number {
  return encoder.encode(value).length;
}

/** Cut at a UTF-8 code point boundary without splitting multibyte text. */
export function cutUtf8(value: string, limit: number): string {
  if (limit <= 0 || value === "") return "";
  const bytes = encoder.encode(value);
  if (bytes.length <= limit) return value;
  let end = limit;
  while (end > 0) {
    try {
      return decoder.decode(bytes.slice(0, end));
    } catch {
      end -= 1;
    }
  }
  return "";
}

export function truncateDigestText(value: string, limit: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (limit <= 0) return "";
  if (byteLength(normalized) <= limit) return normalized;
  return `${cutUtf8(normalized, Math.max(0, limit - 3))}…`;
}

function renderWeeklyDigest(records: SubmissionDigest[]): string {
  const count = records.length;
  const lines = [
    `*Weekly contact digest — ${count} submission${count === 1 ? "" : "s"}*`,
  ];

  const byReason = new Map<string, number>();
  for (const record of records) {
    const reason = (record.reason || "").trim() || "unspecified";
    byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
  }
  if (byReason.size > 0) {
    const parts = [...byReason.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([reason, total]) => `${reason}: ${total}`);
    lines.push(`By reason: ${parts.join(" · ")}`);
  }

  for (const record of records) {
    const when = cutUtf8((record.ts || "").trim(), 10);
    const name =
      `${(record.firstName || "").trim()} ${(record.lastName || "").trim()}`.trim();
    const email = (record.email || "").trim();
    const reason = (record.reason || "").trim();
    const subject = (record.subject || "").trim();
    const preview = truncateDigestText(record.message || "", 160);
    let line = `• ${when || "undated"} — ${name || "(no name)"}`;
    if (email) line += ` <${email}>`;
    if (reason) line += ` — ${reason}`;
    if (subject) line += ` / ${subject}`;
    if (preview) line += ` — ${preview}`;
    lines.push(line);
  }
  return lines.join("\n");
}

/** The returned count is exactly the number of records represented by rows. */
export function buildWeeklyDigestBatch(records: SubmissionDigest[]): {
  text: string;
  count: number;
} {
  const max = Math.min(records.length, MAX_DIGEST_RECORDS);
  for (let count = max; count > 0; count -= 1) {
    const text = renderWeeklyDigest(records.slice(0, count));
    if (byteLength(text) <= MAX_DIGEST_TEXT_BYTES) return { text, count };
  }
  if (max === 0) return { text: renderWeeklyDigest([]), count: 0 };
  // Keep the entry visible even if a legacy record contains oversized fields.
  const text = renderWeeklyDigest([records[0]!]);
  return { text: `${cutUtf8(text, MAX_DIGEST_TEXT_BYTES - 3)}…`, count: 1 };
}

export function formatWeeklyDigest(records: SubmissionDigest[]): string {
  return buildWeeklyDigestBatch(records).text;
}

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

const weekdayNumber: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function berlinParts(ms: number): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DIGEST_TIME_ZONE,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const values: Record<string, string> = {};
  for (const part of parts) values[part.type] = part.value;
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: weekdayNumber[values.weekday ?? "Mon"] ?? 1,
  };
}

function berlinTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  const targetLocal = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = targetLocal;
  for (let i = 0; i < 3; i += 1) {
    const local = berlinParts(guess);
    const observed = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
    );
    const offset = observed - guess;
    const next = targetLocal - offset;
    if (next === guess) break;
    guess = next;
  }
  return guess;
}

/** Next Monday 09:00 Europe/Berlin, matching the former weekly digest cron. */
export function nextWeeklyDigestAt(nowMs: number): number {
  const now = berlinParts(nowMs);
  let daysAhead = (1 - now.weekday + 7) % 7;
  const localMinutes = now.hour * 60 + now.minute;
  if (daysAhead === 0 && localMinutes >= 9 * 60) daysAhead = 7;

  const base = new Date(Date.UTC(now.year, now.month - 1, now.day + daysAhead));
  let target = berlinTimeToUtc(
    base.getUTCFullYear(),
    base.getUTCMonth() + 1,
    base.getUTCDate(),
    9,
    0,
  );
  while (target <= nowMs) {
    const nextDate = new Date(base.getTime() + 7 * 24 * 60 * 60 * 1000);
    base.setTime(nextDate.getTime());
    target = berlinTimeToUtc(
      base.getUTCFullYear(),
      base.getUTCMonth() + 1,
      base.getUTCDate(),
      9,
      0,
    );
  }
  return target;
}
