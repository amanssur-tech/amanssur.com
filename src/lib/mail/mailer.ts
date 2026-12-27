// Contact mail flow: direct relay send, durable queue fallback and Slack alerts.

import { sendSlackMessage } from "@/lib/slack";
import type {
  QueuedNotification,
  QueuedAutoResponder,
  QueueItem,
} from "@/lib/mail/types";
import type {
  ContactStateAcceptance,
  ContactStateRpc,
} from "@/lib/contact/runtime";
import type { Lang } from "@/lib/i18n";
import {
  buildAutoReplyRelayBody,
  buildNotificationRelayBody,
  sendFormNotificationMail,
  sendAutoReplyMail,
} from "@/lib/mail";

export type MailFlowResult = {
  /** True when the site owner's notification was delivered or durably queued. */
  ok: boolean;
  /** True when the site owner's notification is waiting on the queue. */
  queued: boolean;
  /** Timestamp right after the notification step. */
  t2: number;
};

function reasonOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function alertSlack(
  env: Record<string, string>,
  message: string,
): Promise<void> {
  try {
    await sendSlackMessage(message, env);
  } catch (e) {
    // Alerting is best effort; log failures so a bad webhook is visible.
    console.error("[MAIL-SLACK-FAIL]", e);
  }
}

function isRelayRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Enqueue one mail job. When a notification falls back to the queue, the
 * submission acceptance is committed in the same Durable Object transaction.
 */
export async function enqueuePending(
  item: QueueItem,
  state: ContactStateRpc,
  acceptance?: ContactStateAcceptance,
): Promise<void> {
  const record = item as unknown as Record<string, unknown>;
  const kind =
    record.type === "notification"
      ? "notification"
      : record.type === "autoresponder"
        ? "autoreply"
        : null;
  if (!kind) {
    throw new Error("enqueuePending: invalid job type");
  }
  if (!isRelayRecord(record.relay)) {
    throw new Error("enqueuePending: missing relay payload");
  }

  const submissionId =
    typeof record.submissionId === "string" ? record.submissionId : undefined;
  const result = await state.enqueueJob({
    kind,
    relay: record.relay,
    ...(submissionId ? { submissionId } : {}),
    ...(acceptance ? { acceptance } : {}),
  });
  if (!result.queued) {
    throw new Error("enqueuePending: queue rejected the job");
  }
}

/** Returns true when the job is safely on the queue. */
async function tryQueue(
  item: QueuedNotification | QueuedAutoResponder,
  state: ContactStateRpc,
  acceptance?: ContactStateAcceptance,
): Promise<boolean> {
  try {
    await enqueuePending(item, state, acceptance);
    return true;
  } catch (e) {
    console.error(`[MAIL-ERROR] could not queue ${item.type}:`, e);
    return false;
  }
}

/**
 * Sends the two emails a submission produces:
 *
 *   notification → the site owner, so they know a form arrived (reply-to is the visitor)
 *   auto-reply   → the visitor, so they know it arrived at all
 *
 * The contract:
 *   both delivered                    → ok, no alert (the emails are the notification)
 *   notification failed but queued    → ok, acceptance committed, queue retries
 *   notification lost and not queued  → not ok, the visitor is asked to try later
 *   auto-reply lost and not queued    → still ok (the submission reached the site owner), alerted
 *
 * Slack is only touched when the outcome is not the ideal one.
 */
export async function handleContactMailFlow(params: {
  firstName: string;
  lastName: string;
  email: string;
  message: string;
  lang: Lang;
  ip: string;
  notifText: string;
  notifHtml: string;
  notifSubject: string;
  ar: { subject: string; text: string; html: string };
  slackCtx: string;
  env: Record<string, string>;
  isProd: boolean;
  state: ContactStateRpc;
  acceptance: ContactStateAcceptance;
}): Promise<MailFlowResult> {
  const {
    firstName,
    lastName,
    email,
    message,
    lang,
    notifText,
    notifHtml,
    notifSubject,
    ar,
    slackCtx,
    env,
    isProd,
    state,
    acceptance,
  } = params;

  let t2 = Date.now();
  const sendEnv = env;
  const mode = isProd ? "PROD" : "DEV";

  // A broken notification sender cannot be queued either; alert and stop here.
  let notificationRelay: Record<string, unknown>;
  try {
    notificationRelay = buildNotificationRelayBody(
      {
        firstName,
        lastName,
        email,
        message,
        lang,
        subject: notifSubject,
        html: notifHtml,
        text: notifText,
      },
      sendEnv,
    );
  } catch (err) {
    await alertSlack(
      sendEnv,
      `[MAIL-LOST][${mode}] notification failed and could not be queued — nothing was captured\nReason: ${reasonOf(
        err,
      )}\n${slackCtx}`,
    );
    return { ok: false, queued: false, t2 };
  }

  const notificationJob: QueuedNotification = {
    type: "notification",
    queuedAt: new Date().toISOString(),
    relay: notificationRelay,
  };

  const buildAutoResponderJob = (): QueuedAutoResponder => {
    const autoresponderRelay = buildAutoReplyRelayBody(
      {
        toEmail: email,
        subject: ar.subject,
        text: ar.text,
        html: ar.html,
      },
      sendEnv,
    );
    return {
      type: "autoresponder",
      queuedAt: new Date().toISOString(),
      relay: autoresponderRelay,
    };
  };

  try {
    await sendFormNotificationMail(
      {
        firstName,
        lastName,
        email,
        message,
        lang,
        subject: notifSubject,
        html: notifHtml,
        text: notifText,
      },
      sendEnv,
    );
    t2 = Date.now();
  } catch (err) {
    // Preserve the submission and its acceptance before queuing a receipt.
    if (!(await tryQueue(notificationJob, state, acceptance))) {
      await alertSlack(
        sendEnv,
        `[MAIL-LOST][${mode}] notification failed and could not be queued — nothing was captured\nReason: ${reasonOf(
          err,
        )}\n${slackCtx}`,
      );
      return { ok: false, queued: false, t2 };
    }

    let autoReplyQueued = false;
    let autoReplyError: unknown;
    try {
      autoReplyQueued = await tryQueue(
        buildAutoResponderJob(),
        state,
        acceptance,
      );
    } catch (e) {
      autoReplyError = e;
    }
    const queueSummary = autoReplyQueued
      ? "both emails queued for retry"
      : "notification queued for retry; auto-reply could not be queued";
    const autoReplyDetail = autoReplyError
      ? `\nAuto-reply: ${reasonOf(autoReplyError)}`
      : "";
    await alertSlack(
      sendEnv,
      `[MAIL-QUEUED][${mode}] notification failed, ${queueSummary}\nReason: ${reasonOf(
        err,
      )}${autoReplyDetail}\n${slackCtx}`,
    );
    return { ok: true, queued: true, t2 };
  }

  // The submission reached the site owner. The auto-reply is still owed to the
  // visitor; build its relay body here so missing auto-reply config is reported
  // separately and cannot undo the notification above.
  let autoresponderJob: QueuedAutoResponder | undefined;
  try {
    autoresponderJob = buildAutoResponderJob();
    await sendAutoReplyMail(
      {
        toEmail: email,
        subject: ar.subject,
        text: ar.text,
        html: ar.html,
      },
      sendEnv,
    );
  } catch (e) {
    const queued = autoresponderJob
      ? await tryQueue(autoresponderJob, state, acceptance)
      : false;
    await alertSlack(
      sendEnv,
      queued
        ? `[MAIL-QUEUED][${mode}] auto-reply failed, queued for retry\nReason: ${reasonOf(
            e,
          )}\n${slackCtx}`
        : `[MAIL-FAIL][${mode}] auto-reply failed and could not be queued — the visitor gets no confirmation\nReason: ${reasonOf(
            e,
          )}\n${slackCtx}`,
    );
  }

  return { ok: true, queued: false, t2 };
}
