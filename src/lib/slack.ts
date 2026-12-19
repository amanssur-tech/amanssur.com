const SLACK_TIMEOUT_MS = 5_000;

/** Post a message or raw payload to one explicit Slack webhook URL. */
export async function postSlackWebhook(
  webhookUrl: string,
  messageOrPayload: string | Record<string, unknown>,
): Promise<void> {
  if (!webhookUrl) {
    throw new Error("Slack webhook URL is not configured");
  }

  const payload =
    typeof messageOrPayload === "string"
      ? { text: messageOrPayload }
      : messageOrPayload;

  let response: Response;
  try {
    response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Slack webhook unreachable — ${msg}`, { cause: e });
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Slack webhook error: ${response.status} ${response.statusText}: ${text}`,
    );
  }
}

/** Post a message or raw payload to the configured site-alert webhook. */
export async function sendSlackMessage(
  messageOrPayload: string | Record<string, unknown>,
  env: Record<string, string>,
): Promise<void> {
  const webhookUrl = env.SLACK_WEBHOOK_URL;
  if (!webhookUrl) {
    throw new Error("Slack webhook URL not configured in SLACK_WEBHOOK_URL");
  }
  await postSlackWebhook(webhookUrl, messageOrPayload);
}
