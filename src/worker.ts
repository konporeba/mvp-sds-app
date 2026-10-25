import { handle } from "@astrojs/cloudflare/handler";
import { logError } from "@/lib/log";
import { runReminderJob } from "@/lib/services/reminder-job";

// The Worker's entrypoint: the Astro app for requests, plus the cron that checks the deadline
// reminders (triggers.crons in wrangler.jsonc). A failed run is logged and never rethrown, so it
// cannot affect the next one.
// The Workers runtime types are not installed; this is the part of the context used here.
interface CronContext {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  fetch: handle,
  scheduled(_controller: unknown, _env: unknown, ctx: CronContext) {
    ctx.waitUntil(
      runReminderJob().catch((error: unknown) => {
        logError("reminder_job_failed", { message: error instanceof Error ? error.message : "unknown error" });
      }),
    );
  },
};
