// Local digest tool for stored contact submissions; posts a summary to Slack
// for the requested range.

import { sendSlackMessage } from "../src/lib/slack.ts";

// Environment values arrive through the Worker env, not Node process globals.
// Submissions live in the SUBMISSIONS KV binding; older shapes are tolerated.
interface Submission {
  ts?: string; // ISO timestamp when stored
  date?: string; // alternative timestamp field
  firstName?: string;
  lastName?: string;
  name?: string;
  email?: string;
  reason?: string;
  message?: string;
  lang?: string;
  ip: string;
}

// Worker requests have no process.argv; parse options from params instead.
function parseArgsFromParams(
  params: URLSearchParams | Record<string, string | undefined>,
) {
  const out: { hours?: number; since?: Date; dry?: boolean } = {};
  if (params instanceof URLSearchParams) {
    if (params.has("hours")) out.hours = Number(params.get("hours"));
    const since = params.get("since");
    if (since) out.since = new Date(since);
    if (params.has("dry") || params.has("dry-run")) out.dry = true;
  } else {
    if (params["hours"]) out.hours = Number(params["hours"]);
    const since = params["since"];
    if (since) out.since = new Date(since);
    if (params["dry"] === "true" || params["dry-run"] === "true")
      out.dry = true;
  }
  return out;
}

async function loadSubmissions(env: {
  SUBMISSIONS: KVNamespace;
}): Promise<Submission[]> {
  try {
    const raw = await env.SUBMISSIONS.get("submissions.json");
    if (!raw) {
      console.warn("[digest-slack] No submissions data found in KV.");
      return [];
    }
    const data = JSON.parse(raw);
    if (Array.isArray(data)) return data as Submission[];
    console.warn("[digest-slack] submissions.json is not an array; ignoring.");
    return [];
  } catch (e) {
    console.error("[digest-slack] Failed to read submissions from KV:", e);
    return [];
  }
}

async function saveSubmissions(
  env: { SUBMISSIONS: KVNamespace },
  subs: Submission[],
) {
  try {
    await env.SUBMISSIONS.put("submissions.json", JSON.stringify(subs));
  } catch (e) {
    console.warn("[digest-slack] Failed to save submissions to KV:", e);
  }
}

function getSubmissionTime(s: Submission): Date | null {
  const t = s.ts || s.date;
  if (!t) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

function withinRange(s: Submission, since: Date): boolean {
  const d = getSubmissionTime(s);
  if (!d) return false;
  return d >= since;
}

function truncate(str: string | undefined, n: number): string {
  if (!str) return "";
  return str.length <= n ? String(str) : String(str).slice(0, n - 1) + "…";
}

function formatName(s: Submission): string {
  if (s.name) return s.name;
  const f = s.firstName || "";
  const l = s.lastName || "";
  const n = `${f} ${l}`.trim();
  return n || "(no name)";
}

function summarize(subs: Submission[], since: Date) {
  const byReason: Record<string, number> = {};
  const emails = new Set<string>();
  for (const s of subs) {
    if (s.email) emails.add(s.email.toLowerCase());
    const r = (s.reason || "unspecified").toLowerCase();
    byReason[r] = (byReason[r] || 0) + 1;
  }
  const reasonLines = Object.entries(byReason)
    .sort((a, b) => b[1] - a[1])
    .map(([r, c]) => `• ${r}: ${c}`)
    .join("\n");

  const items = subs
    .slice()
    .sort((a, b) => {
      const da = getSubmissionTime(a)?.getTime() ?? 0;
      const db = getSubmissionTime(b)?.getTime() ?? 0;
      return db - da;
    })
    .map((s) => {
      const d = getSubmissionTime(s);
      const when = d
        ? d.toISOString().replaceAll("T", " ").replaceAll("Z", " UTC")
        : "(no time)";
      const name = formatName(s);
      const email = s.email || "(no email)";
      const preview = truncate((s.message || "").replaceAll(/\s+/g, " "), 160);
      return `• ${when} — ${name} <${email}> — ${preview}`;
    })
    .join("\n");

  const hours = Math.round((Date.now() - since.getTime()) / 36e5);
  const header = `*Daily Digest — last ${hours}h*`;
  const totals = `Total: *${subs.length}* • Unique emails: *${emails.size}*`;
  const range = `Since: ${since.toISOString()}`;

  let text = `${header}\n${totals}\n${range}`;
  if (reasonLines) text += `\n\n*By reason:*\n${reasonLines}`;
  if (items) text += `\n\n*Submissions:*\n${items}`;

  if (text.length > 9500) text = text.slice(0, 9490) + "…";
  return text;
}

export async function main(
  env: { SUBMISSIONS: KVNamespace; [key: string]: unknown },
  params?: URLSearchParams | Record<string, string | undefined>,
) {
  const args = parseArgsFromParams(params || {});
  const since =
    args.since ??
    new Date(
      Date.now() -
        (args.hours && args.hours > 0 ? args.hours : 24) * 60 * 60 * 1000,
    );

  const all = await loadSubmissions(env);
  const recent = all.filter((s) => withinRange(s, since));

  const msg = summarize(recent, since);
  console.log("\n[digest-slack] Preview:\n" + msg + "\n");

  if (args.dry) {
    console.log("[digest-slack] Dry-run mode: not posting to Slack.");
    return;
  }

  // Digest summaries use their own channel; operational alerts use SLACK_WEBHOOK_URL.
  await sendSlackMessage(msg, env as Record<string, string>, "SLACK_DIGEST_WEBHOOK_URL");

  // Clear only after a successful post, so a failed digest does not lose entries.
  await saveSubmissions(env, []);
  console.log("[digest-slack] Posted to Slack successfully.");
}
