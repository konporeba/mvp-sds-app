// Structured error lines for Cloudflare Workers Logs, which indexes JSON fields.
// Pass codes, statuses, messages and user ids only: never emails, passwords or tokens.
export function logError(event: string, details: Record<string, unknown> = {}) {
  // eslint-disable-next-line no-console -- Workers Logs captures console output; this is the intended sink.
  console.error(JSON.stringify({ level: "error", event, ...details }));
}
