// Relay transport and mail-body builders shared by direct sends and queue replay.

import type {
  NotificationMailOptions,
  AutoReplyMailOptions,
  SubmissionMeta,
} from "./types";

export {
  buildAutoReply,
  type AutoReplyParams,
  type AutoReplyI18n,
} from "./templates/contact-autoreply";

export {
  buildContactNotif,
  type ContactNotifParams,
} from "./templates/contact-notif";

const RELAY_TIMEOUT_MS = 10_000;

function env(key: string, cfEnv: Record<string, string>): string | undefined {
  return cfEnv[key];
}

export async function hmacSHA256(key: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const keyData = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    keyData,
    enc.encode(message),
  );
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const getEnv = env;

/**
 * Post one message to the relay, and throw if the relay did not accept it.
 *
 * The relay answers with a status code and nothing else is guaranteed, so the
 * status is the only thing that says whether a message was handed off. Both
 * senders used to log the status and return normally, which made an HTTP error
 * indistinguishable from a delivered email — every caller downstream, including
 * the queue retry, treated a failed send as success.
 */
async function postToRelay(
  cfEnv: Record<string, string>,
  body: Record<string, unknown>,
  label: string,
): Promise<void> {
  const relayUrl = env("STELLAR_RELAY_URL", cfEnv);
  const relayToken = env("STELLAR_RELAY_TOKEN", cfEnv);
  const hmacSecret = env("STELLAR_HMAC_SECRET", cfEnv);

  if (!relayUrl) {
    throw new Error(`${label}: STELLAR_RELAY_URL is not defined`);
  }
  if (!relayToken) {
    throw new Error(`${label}: STELLAR_RELAY_TOKEN is not defined`);
  }
  if (!hmacSecret) {
    throw new Error(`${label}: STELLAR_HMAC_SECRET is not defined`);
  }

  const bodyString = JSON.stringify(body);
  const signature = await hmacSHA256(hmacSecret, bodyString);

  let response: Response;
  try {
    response = await fetch(relayUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Relay-Token": relayToken,
        "X-Signature": signature,
      },
      body: bodyString,
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${label}: relay unreachable — ${msg}`, { cause: err });
  }

  if (!response.ok) {
    // Body is usually a short error string from the relay; keep it for the log,
    // trimmed, because it is the only diagnostic we get.
    const detail = await response.text().catch(() => "");
    const trimmed = detail.replace(/\s+/g, " ").trim().slice(0, 200);
    throw new Error(
      `${label}: relay rejected the message — HTTP ${response.status}${trimmed ? ` — ${trimmed}` : ""}`,
    );
  }

  console.log(`[Mail] ${label} accepted by relay (HTTP ${response.status})`);
}

/** Build the exact relay body for a notification so the queue can replay it. */
export function buildNotificationRelayBody(
  opts: NotificationMailOptions,
  cfEnv: Record<string, string>,
  submission?: SubmissionMeta,
): Record<string, unknown> {
  const to = env("MAIL_TO", cfEnv);
  if (!to) {
    throw new Error("notification: MAIL_TO is not defined");
  }

  const body: Record<string, unknown> = {
    smtpAccount: "form",
    to,
    from: `${opts.firstName} ${opts.lastName}`,
    replyTo: `${opts.firstName} ${opts.lastName} <${opts.email}>`,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
  };
  if (submission) {
    body.submissionId = submission.submissionId;
    body.digest = submission.digest;
  }
  return body;
}

/** Build the exact relay body for an auto-reply so the queue can replay it. */
export function buildAutoReplyRelayBody(
  opts: AutoReplyMailOptions,
  cfEnv: Record<string, string>,
): Record<string, unknown> {
  const from = env("MAIL_FROM_AUTOREPLY", cfEnv);
  const replyTo = env("MAIL_TO", cfEnv);
  if (!from || !replyTo) {
    throw new Error("auto-reply: MAIL_FROM_AUTOREPLY and MAIL_TO must be defined");
  }

  return {
    smtpAccount: "autoreply",
    to: opts.toEmail,
    from,
    replyTo,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
  };
}

/** Send the notification email to you (MAIL_TO) using the form@ account. */
export async function sendFormNotificationMail(
  opts: NotificationMailOptions,
  cfEnv: Record<string, string>,
  submission?: SubmissionMeta,
): Promise<void> {
  await postToRelay(
    cfEnv,
    buildNotificationRelayBody(opts, cfEnv, submission),
    "notification",
  );
}

/** Replay a relay body that was stored at enqueue time, without rebuilding it. */
export async function sendStoredRelayBody(
  cfEnv: Record<string, string>,
  body: Record<string, unknown>,
  label = "queued mail",
): Promise<void> {
  await postToRelay(cfEnv, body, label);
}

/** Send the auto‑reply to the client using the autoreply@ account. */
export async function sendAutoReplyMail(
  opts: AutoReplyMailOptions,
  cfEnv: Record<string, string>,
): Promise<void> {
  await postToRelay(cfEnv, buildAutoReplyRelayBody(opts, cfEnv), "auto-reply");
}
