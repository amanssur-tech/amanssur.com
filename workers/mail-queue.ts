/// <reference types="@cloudflare/workers-types" />
// Local development harness for the mail queue contract. Production queueing
// happens on the Stellar host; this Worker exists for local tests.
import { sendFormNotificationMail, sendAutoReplyMail } from "../src/lib/mail";
import type {
  NotificationMailOptions,
  AutoReplyMailOptions,
} from "../src/lib/mail/types";

declare const MAIL_QUEUE: KVNamespace;

interface MailItem {
  type: "notification" | "autoresponder";
  payload: Record<string, unknown>;
  relay?: Record<string, unknown>;
  queuedAt?: string;
}

async function readQueue(): Promise<MailItem[]> {
  const queueValue = await MAIL_QUEUE.get("queue");
  if (!queueValue) return [];

  try {
    const parsed: unknown = JSON.parse(queueValue);
    return Array.isArray(parsed) ? (parsed as MailItem[]) : [];
  } catch (e) {
    console.error("Failed to parse mail queue:", e);
    return [];
  }
}

async function writeQueue(queue: MailItem[]): Promise<void> {
  await MAIL_QUEUE.put("queue", JSON.stringify(queue));
}

async function processMailQueue(env: Record<string, unknown>) {
  const queue = await readQueue();
  const remainingQueue: MailItem[] = [];

  for (const mail of queue) {
    try {
      if (mail.type === "notification") {
        await sendFormNotificationMail(
          mail.payload as unknown as NotificationMailOptions,
          env as Record<string, string>,
        );
      } else if (mail.type === "autoresponder") {
        await sendAutoReplyMail(
          mail.payload as unknown as AutoReplyMailOptions,
          env as Record<string, string>,
        );
      }
    } catch (error) {
      console.error(`Failed to send mail of type ${mail.type}:`, error);
      remainingQueue.push(mail);
    }
  }

  await writeQueue(remainingQueue);
}

async function enqueue(request: Request): Promise<Response> {
  const data = (await request.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  const type = data?.type;
  const payload = data?.payload;
  const relay = data?.relay;

  if (
    !data ||
    (type !== "notification" && type !== "autoresponder") ||
    !payload ||
    typeof payload !== "object" ||
    !relay ||
    typeof relay !== "object"
  ) {
    return Response.json(
      { success: false, error: "Invalid queue job" },
      { status: 400 },
    );
  }

  const queue = await readQueue();
  const item: MailItem = {
    type,
    payload: payload as Record<string, unknown>,
    relay: relay as Record<string, unknown>,
  };
  if (typeof data.queuedAt === "string") {
    item.queuedAt = data.queuedAt;
  }
  queue.push(item);
  await writeQueue(queue);

  return Response.json({ success: true }, { status: 201 });
}

addEventListener(
  "scheduled",
  (event: ScheduledEvent & { env: Record<string, unknown> }) => {
    event.waitUntil(processMailQueue(event.env));
  },
);

addEventListener(
  "fetch",
  (event: FetchEvent & { env: Record<string, unknown> }) => {
    event.respondWith(
      (async () => {
        const url = new URL(event.request.url);
        if (event.request.method === "POST" && url.pathname !== "/drain") {
          return enqueue(event.request);
        }

        try {
          await processMailQueue(event.env);
          return new Response("Mail queue processed successfully.", {
            status: 200,
          });
        } catch (error) {
          return new Response(`Error processing mail queue: ${error}`, {
            status: 500,
          });
        }
      })(),
    );
  },
);
