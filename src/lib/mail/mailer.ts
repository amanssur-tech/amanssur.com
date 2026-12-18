// Contact mail flow: direct relay send, durable queue fallback and Slack alerts.

import { sendSlackMessage } from "@/lib/slack";
import { enqueuePending } from "@/lib/data/store";
import type {
  QueuedNotification,
  QueuedAutoResponder,
  SubmissionMeta,
} from "@/lib/mail/types";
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

/** Returns true when the job is safely on the queue. */
async function tryQueue(
  item: QueuedNotification | QueuedAutoResponder,
  env: Record<string, string>,
): Promise<boolean> {
  try {
    await enqueuePending(item, env);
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
 *   notification failed but queued    → ok, the submission survives and the queue retries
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
  lang: string;
  ip: string;
  notifText: string;
  notifHtml: string;
  notifSubject: string;
  ar: { subject: string; text: string; html: string };
  slackCtx: string;
  submission: SubmissionMeta;
  env: Record<string, string>;
  isProd: boolean;
}): Promise<MailFlowResult> {
  const {
    firstName,
    lastName,
    email,
    message,
    lang,
    ip,
    notifText,
    notifHtml,
    notifSubject,
    ar,
    slackCtx,
    submission,
    env,
    isProd,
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
        lang: lang as "en" | "de",
        subject: notifSubject,
        html: notifHtml,
        text: notifText,
      },
      sendEnv,
      submission,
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

  // The queue carries the submission metadata at the job root; replaying the
  // stripped relay must not create a second digest record later.
  const queueNotificationRelay = { ...notificationRelay };
  delete queueNotificationRelay.submissionId;
  delete queueNotificationRelay.digest;
  const notificationJob = {
    type: "notification",
    queuedAt: new Date().toISOString(),
    submissionId: submission.submissionId,
    digest: submission.digest,
    relay: queueNotificationRelay,
    payload: {
      firstName,
      lastName,
      email,
      message,
      lang: lang as "en" | "de",
      ip,
      text: notifText,
      html: notifHtml,
      subject: notifSubject,
    },
  } as QueuedNotification;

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
      payload: {
        toEmail: email,
        subject: ar.subject,
        text: ar.text,
        html: ar.html,
        firstName,
        lastName,
        lang: lang as "en" | "de",
      },
    };
  };

  try {
    await sendFormNotificationMail(
      {
        firstName,
        lastName,
        email,
        message,
        lang: lang as "en" | "de",
        subject: notifSubject,
        html: notifHtml,
        text: notifText,
      },
      sendEnv,
      submission,
    );
    t2 = Date.now();
  } catch (err) {
    // Preserve the submission before queuing a receipt for the visitor.
    if (!(await tryQueue(notificationJob, sendEnv))) {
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
      autoReplyQueued = await tryQueue(buildAutoResponderJob(), sendEnv);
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
      ? await tryQueue(autoresponderJob, sendEnv)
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
