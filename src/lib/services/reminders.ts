import type { SupabaseClient } from "@supabase/supabase-js";
import { runIsStale, sortReminders } from "@/lib/reminders";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { OpenReminder, ReminderHealth, ReminderKind, ReminderStage } from "@/types";

// What the dashboard shows. Read with the signed-in admin's own client: the view and the
// tables are admin-only by RLS, so a caregiver gets nothing.

interface OpenReminderRow {
  id: number;
  participant_id: string;
  first_name: string;
  last_name: string;
  kind: ReminderKind;
  stage: ReminderStage;
  due_date: string;
  emailed_at: string | null;
  email_attempts: number;
  last_error: string | null;
}

const COLUMNS =
  "id, participant_id, first_name, last_name, kind, stage, due_date, emailed_at, email_attempts, last_error";

export async function listOpenReminders(supabase: SupabaseClient): Promise<ServiceResult<OpenReminder[]>> {
  const { data, error } = await supabase
    .from("open_deadline_reminders")
    .select(COLUMNS)
    .overrideTypes<OpenReminderRow[], { merge: false }>();
  if (error) return failure("reminder_list_failed", error);
  const reminders = data.map((row) => ({
    id: row.id,
    participantId: row.participant_id,
    firstName: row.first_name,
    lastName: row.last_name,
    kind: row.kind,
    stage: row.stage,
    dueDate: row.due_date,
    emailedAt: row.emailed_at,
    emailAttempts: row.email_attempts,
    lastError: row.last_error,
  }));
  return success(sortReminders(reminders));
}

/** When the job last finished a run, and whether that is too long ago. */
export async function getReminderHealth(
  supabase: SupabaseClient,
  now = new Date(),
): Promise<ServiceResult<ReminderHealth>> {
  const { data, error } = await supabase
    .from("reminder_runs")
    .select("ran_at")
    .order("ran_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ ran_at: string }>();
  if (error) return failure("reminder_health_failed", error);
  const lastRunAt = data?.ran_at ?? null;
  return success({ lastRunAt, stale: runIsStale(lastRunAt, now) });
}
