// src/lib/mail/mailer.ts
// Central mail orchestration used by /api/contact

import { sendSlackMessage } from "@/lib/slack";
import { enqueuePending } from "@/lib/data/store";
import type { QueuedNotification, QueuedAutoResponder } from "@/lib/mail/types";
import { sendFormNotificationMail, sendAutoReplyMail } from "@/lib/mail";

export type MailFlowResult = {
  /** True when the submission reached the site owner, or both emails are durably queued. */
  ok: boolean;
  /** True when nothing was delivered but the emails are waiting on the queue. */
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
  } catch {
    // Alerting is best effort; never let it change the outcome.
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
 *   anything failed but queued        → ok, the data survives and the queue retries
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
    env,
    isProd,
  } = params;

  let t2 = Date.now();
  const sendEnv = env;
  const mode = isProd ? "PROD" : "DEV";

  const notificationJob = {
    type: "notification",
    queuedAt: new Date().toISOString(),
    payload: {
      firstName,
      lastName,
      email,
      message,
      lang: lang as "en" | "de",
      ip,
      text: notifText,
      html: notifHtml,
    },
  } as QueuedNotification;

  const autoresponderJob = {
    type: "autoresponder",
    queuedAt: new Date().toISOString(),
    payload: {
      toEmail: email,
      subject: ar.subject,
      text: ar.text,
      html: ar.html,
      firstName,
      lastName,
      lang: lang as "en" | "de",
    },
  } as QueuedAutoResponder;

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
    );
    t2 = Date.now();
  } catch (err) {
    // The submission reached neither the site owner nor the queue. Queue both so
    // the visitor is not asked to retype everything for a failure that is not
    // their fault — that is what the queue exists for.
    const notificationQueued = await tryQueue(notificationJob, sendEnv);
    const autoReplyQueued = await tryQueue(autoresponderJob, sendEnv);

    if (!notificationQueued) {
      await alertSlack(
        sendEnv,
        `[MAIL-LOST][${mode}] notification failed and could not be queued — nothing was captured\nReason: ${reasonOf(
          err,
        )}\n${slackCtx}`,
      );
      return { ok: false, queued: false, t2 };
    }

    await alertSlack(
      sendEnv,
      `[MAIL-QUEUED][${mode}] notification failed, both emails queued for retry\nReason: ${reasonOf(
        err,
      )}${autoReplyQueued ? "" : "\nNOTE: the auto-reply could not be queued"}\n${slackCtx}`,
    );
    return { ok: true, queued: true, t2 };
  }

  // The submission reached the site owner. The auto-reply is still owed to the visitor,
  // a failure here is queued in every environment, not just DEV.
  try {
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
    const queued = await tryQueue(autoresponderJob, sendEnv);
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
