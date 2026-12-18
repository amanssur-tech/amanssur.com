// Local development harness for the mail queue contract. Production queueing
// happens on the Stellar host; this Worker exists for local tests.
import { sendStoredRelayBody } from "../src/lib/mail";

type WorkerEnv = Record<string, unknown> & { MAIL_QUEUE: KVNamespace };

interface MailItem {
  type: "notification" | "autoresponder";
  payload: Record<string, unknown>;
  relay: Record<string, unknown>;
  queuedAt?: string;
  submissionId?: string;
  digest?: Record<string, unknown>;
}

async function readQueue(env: WorkerEnv): Promise<MailItem[]> {
  const queueValue = await env.MAIL_QUEUE.get("queue");
  if (!queueValue) return [];

  try {
    const parsed: unknown = JSON.parse(queueValue);
    return Array.isArray(parsed) ? (parsed as MailItem[]) : [];
  } catch (e) {
    console.error("Failed to parse mail queue:", e);
    return [];
  }
}

async function writeQueue(env: WorkerEnv, queue: MailItem[]): Promise<void> {
  await env.MAIL_QUEUE.put("queue", JSON.stringify(queue));
}

async function processMailQueue(env: WorkerEnv): Promise<void> {
  const queue = await readQueue(env);
  const remainingQueue: MailItem[] = [];

  for (const mail of queue) {
    try {
      if (!mail.relay || typeof mail.relay !== "object") {
        throw new Error("Stored relay body missing");
      }
      await sendStoredRelayBody(
        env as unknown as Record<string, string>,
        mail.relay,
        mail.type === "notification" ? "notification" : "auto-reply",
      );
    } catch (error) {
      console.error(`Failed to send mail of type ${mail.type}:`, error);
      remainingQueue.push(mail);
    }
  }

  await writeQueue(env, remainingQueue);
}

async function enqueue(request: Request, env: WorkerEnv): Promise<Response> {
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

  const queue = await readQueue(env);
  const item: MailItem = {
    type,
    payload: payload as Record<string, unknown>,
    relay: relay as Record<string, unknown>,
  };
  if (typeof data.queuedAt === "string") {
    item.queuedAt = data.queuedAt;
  }
  if (typeof data.submissionId === "string") {
    item.submissionId = data.submissionId;
  }
  if (
    data.digest &&
    typeof data.digest === "object" &&
    !Array.isArray(data.digest)
  ) {
    item.digest = data.digest as Record<string, unknown>;
  }
  queue.push(item);
  await writeQueue(env, queue);

  return Response.json({ success: true }, { status: 201 });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname !== "/drain") {
      return enqueue(request, env);
    }

    try {
      await processMailQueue(env);
      return new Response("Mail queue processed successfully.", {
        status: 200,
      });
    } catch (error) {
      return new Response(`Error processing mail queue: ${error}`, {
        status: 500,
      });
    }
  },

  async scheduled(_event: ScheduledEvent, env: WorkerEnv): Promise<void> {
    await processMailQueue(env);
  },
};
