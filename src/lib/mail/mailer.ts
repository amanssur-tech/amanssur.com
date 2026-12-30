// Contact delivery outbox builders and best-effort owner alerts. Delivery
// itself runs through the Durable Object job queue using stable per-mail keys.
import { sendSlackMessage } from "@/lib/slack";
import type { ContactStateOutboxJob } from "@/lib/contact/runtime";
import type { Lang } from "@/lib/i18n";
import {
  buildAutoReplyRelayBody,
  buildNotificationRelayBody,
} from "@/lib/mail";

export type ContactOutboxBuild = {
  jobs: ContactStateOutboxJob[];
  autoReplyError?: string;
};

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function alertContactMailIssue(
  env: Record<string, string>,
  message: string,
): Promise<void> {
  try {
    await sendSlackMessage(message, env);
  } catch (error) {
    // Alerting is best effort; log failures so a bad webhook is visible.
    console.error("[MAIL-SLACK-FAIL]", error);
  }
}

/**
 * Build the durable delivery jobs for one accepted submission. The owner
 * notification is required; a missing auto-reply configuration is reported
 * separately so it cannot block storing and delivering the notification.
 */
export function buildContactOutbox(params: {
  firstName: string;
  lastName: string;
  email: string;
  message: string;
  lang: Lang;
  notifSubject: string;
  notifText: string;
  notifHtml: string;
  ar: { subject: string; text: string; html: string };
  env: Record<string, string>;
}): ContactOutboxBuild {
  const notificationRelay = buildNotificationRelayBody(
    {
      firstName: params.firstName,
      lastName: params.lastName,
      email: params.email,
      message: params.message,
      lang: params.lang,
      subject: params.notifSubject,
      text: params.notifText,
      html: params.notifHtml,
    },
    params.env,
  );
  const jobs: ContactStateOutboxJob[] = [
    { kind: "notification", relay: notificationRelay },
  ];
  try {
    const autoReplyRelay = buildAutoReplyRelayBody(
      {
        toEmail: params.email,
        subject: params.ar.subject,
        text: params.ar.text,
        html: params.ar.html,
      },
      params.env,
    );
    jobs.push({ kind: "autoreply", relay: autoReplyRelay });
    return { jobs };
  } catch (error) {
    return { jobs, autoReplyError: reasonOf(error) };
  }
}
