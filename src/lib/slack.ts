/** Post a message or raw payload to the configured Slack webhook. */
export async function sendSlackMessage(
  messageOrPayload: string | Record<string, unknown>,
  env: Record<string, string>,
): Promise<void> {
  const webhookUrl = env.SLACK_WEBHOOK_URL;
  if (!webhookUrl) {
    throw new Error("Slack webhook URL not configured in SLACK_WEBHOOK_URL");
  }

  const payload =
    typeof messageOrPayload === "string"
      ? { text: messageOrPayload }
      : messageOrPayload;

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Slack webhook error: ${response.status} ${response.statusText}: ${text}`,
    );
  }
}
