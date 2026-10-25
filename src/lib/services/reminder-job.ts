import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail as defaultSendEmail } from "@/lib/email";
import { logError } from "@/lib/log";
import { buildDigest } from "@/lib/reminders";
import { facilityToday } from "@/lib/rotation";
import { createAdminClient } from "@/lib/supabase-admin";
import type { ReminderKind, ReminderStage } from "@/types";

// One run of the deadline reminder job (S-07), started by the Worker's cron (src/worker.ts).
// It uses the service-role client for the four reminder functions only, through rpc(): it never
// selects from a table. The functions are security definer and executable by service_role alone,
// so the admin-only dates reach nobody else. Nothing is logged but codes and counts.

export interface ReminderJobResult {
  created: number;
  emailed: number;
  failed: number;
}

interface PendingRow {
  reminder_id: number;
  first_name: string;
  last_name: string;
  kind: ReminderKind;
  stage: ReminderStage;
  due_date: string;
  admin_email: string | null;
}

interface Deps {
  client?: SupabaseClient | null;
  sendEmail?: typeof defaultSendEmail;
  now?: Date;
}

const NO_ADMIN_EMAIL = "Brak adresu e-mail administratora.";

export async function runReminderJob({
  client = createAdminClient(),
  sendEmail = defaultSendEmail,
  now = new Date(),
}: Deps = {}): Promise<ReminderJobResult> {
  const result: ReminderJobResult = { created: 0, emailed: 0, failed: 0 };
  // A failed create or list step means the job did not do its work: no heartbeat is written then,
  // so the dashboard's "checker not running" warning appears instead of a false all-clear.
  let worked = true;
  if (!client) {
    logError("reminder_job_not_configured");
    return result;
  }

  const created = await client.rpc("run_deadline_reminders");
  if (created.error) {
    worked = false;
    logError("reminder_create_failed", { code: created.error.code, message: created.error.message });
  } else {
    result.created = Number(created.data ?? 0);
  }

  const pending = await client.rpc("pending_reminder_emails");
  if (pending.error) {
    worked = false;
    logError("reminder_pending_failed", { code: pending.error.code, message: pending.error.message });
  } else {
    const rows = (pending.data ?? []) as PendingRow[];
    if (rows.length > 0) {
      const ids = rows.map((row) => row.reminder_id);
      const to = rows[0].admin_email;
      let error: string | null = NO_ADMIN_EMAIL;
      if (to) {
        const digest = buildDigest(
          rows.map((row) => ({
            firstName: row.first_name,
            lastName: row.last_name,
            kind: row.kind,
            dueDate: row.due_date,
          })),
          facilityToday(now),
        );
        const sent = await sendEmail({ to, ...digest });
        error = sent.ok ? null : sent.message;
      } else {
        logError("reminder_admin_email_missing", { reminders: rows.length });
      }
      if (error === null) result.emailed = rows.length;
      else result.failed = rows.length;

      const recorded = await client.rpc("record_reminder_email", { p_ids: ids, p_error: error });
      if (recorded.error) {
        logError("reminder_record_email_failed", { code: recorded.error.code, message: recorded.error.message });
      }
    }
  }

  // The dashboard reads this row to tell that the job is alive.
  if (!worked) return result;
  const run = await client.rpc("record_reminder_run", {
    p_created: result.created,
    p_emailed: result.emailed,
    p_failed: result.failed,
  });
  if (run.error) logError("reminder_record_run_failed", { code: run.error.code, message: run.error.message });

  return result;
}
