// Extract string-valued environment entries while leaving bindings like
// Durable Objects out of code paths that expect simple configuration records.
export function readStringEnv(source: unknown): Record<string, string> {
  if (typeof source !== "object" || source === null) return {};
  const record = source as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") result[key] = value;
  }
  return result;
}
