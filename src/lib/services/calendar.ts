import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/calendar";
import type { EventInput } from "@/lib/schemas/calendar";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { CalendarEvent } from "@/types";

// Calendar events. Everyone reads; only the admin writes (RLS). The announce columns are set by
// a database trigger, so the service only reads them: see supabase/migrations/…_calendar_events.sql.

const NOT_FOUND = "Nie znaleziono wydarzenia.";

/** Events listed under "Starsze": this many days back. */
export const RECENT_DAYS = 30;

interface EventRow {
  id: string;
  title: string;
  starts_on: string;
  starts_at: string | null;
  ends_at: string | null;
  note: string | null;
  announced_at: string | null;
  announced_by: string | null;
  announce_kind: "new" | "changed" | null;
  notified_at: string | null;
  email_failed: number;
}

const COLUMNS =
  "id, title, starts_on, starts_at, ends_at, note, announced_at, announced_by, announce_kind, notified_at, email_failed";

/** Postgres returns "09:00:00"; the app works with "09:00". */
const hhmm = (time: string | null) => (time ? time.slice(0, 5) : null);

function toEvent(row: EventRow): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    startsOn: row.starts_on,
    startsAt: hhmm(row.starts_at),
    endsAt: hhmm(row.ends_at),
    note: row.note,
    announcedAt: row.announced_at,
    announcedBy: row.announced_by,
    announceKind: row.announce_kind,
    notifiedAt: row.notified_at,
    emailFailed: row.email_failed,
  };
}

function toRow(input: EventInput) {
  return {
    title: input.title,
    starts_on: input.date,
    starts_at: input.startTime,
    ends_at: input.endTime,
    note: input.note,
  };
}

/** Today and later, earliest first. */
export async function listUpcoming(supabase: SupabaseClient, today: string): Promise<ServiceResult<CalendarEvent[]>> {
  const { data, error } = await supabase
    .from("calendar_events")
    .select(COLUMNS)
    .gte("starts_on", today)
    .order("starts_on")
    .order("starts_at", { nullsFirst: true })
    .overrideTypes<EventRow[], { merge: false }>();
  if (error) return failure("calendar_list_failed", error);
  return success(data.map(toEvent));
}

/** The last RECENT_DAYS days before today, newest first. */
export async function listRecent(supabase: SupabaseClient, today: string): Promise<ServiceResult<CalendarEvent[]>> {
  const { data, error } = await supabase
    .from("calendar_events")
    .select(COLUMNS)
    .gte("starts_on", addDays(today, -RECENT_DAYS))
    .lt("starts_on", today)
    .order("starts_on", { ascending: false })
    .order("starts_at", { nullsFirst: true })
    .overrideTypes<EventRow[], { merge: false }>();
  if (error) return failure("calendar_recent_failed", error);
  return success(data.map(toEvent));
}

/** Every event, for the admin's list. */
export async function listAllEvents(supabase: SupabaseClient): Promise<ServiceResult<CalendarEvent[]>> {
  const { data, error } = await supabase
    .from("calendar_events")
    .select(COLUMNS)
    .order("starts_on", { ascending: false })
    .order("starts_at", { nullsFirst: true })
    .limit(500)
    .overrideTypes<EventRow[], { merge: false }>();
  if (error) return failure("calendar_all_failed", error);
  return success(data.map(toEvent));
}

export async function getEvent(supabase: SupabaseClient, id: string): Promise<ServiceResult<CalendarEvent | null>> {
  const { data, error } = await supabase.from("calendar_events").select(COLUMNS).eq("id", id).maybeSingle<EventRow>();
  if (error) return failure("calendar_get_failed", error);
  return success(data ? toEvent(data) : null);
}

export async function createEvent(supabase: SupabaseClient, input: EventInput): Promise<ServiceResult<CalendarEvent>> {
  const { data, error } = await supabase
    .from("calendar_events")
    .insert(toRow(input))
    .select(COLUMNS)
    .single<EventRow>();
  if (error) return failure("calendar_save_failed", error);
  return success(toEvent(data));
}

export async function updateEvent(
  supabase: SupabaseClient,
  id: string,
  input: EventInput,
): Promise<ServiceResult<CalendarEvent>> {
  const { data, error } = await supabase
    .from("calendar_events")
    .update(toRow(input))
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<EventRow>();
  if (error) return failure("calendar_save_failed", error);
  return data ? success(toEvent(data)) : { ok: false, message: NOT_FOUND };
}

export async function deleteEvent(supabase: SupabaseClient, id: string): Promise<ServiceResult<CalendarEvent>> {
  const { data, error } = await supabase
    .from("calendar_events")
    .delete()
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<EventRow>();
  if (error) return failure("calendar_delete_failed", error);
  return data ? success(toEvent(data)) : { ok: false, message: NOT_FOUND };
}

/** Records that the signed-in user has opened the calendar. */
export async function markSeen(supabase: SupabaseClient): Promise<ServiceResult> {
  const { error } = await supabase.rpc("mark_calendar_seen");
  if (error) return failure("calendar_seen_failed", error);
  return success(undefined);
}

/** The upcoming events announced since the signed-in user last opened the calendar. */
export async function listNewEvents(supabase: SupabaseClient): Promise<ServiceResult<CalendarEvent[]>> {
  const { data, error } = await supabase
    .from("new_calendar_events")
    .select(COLUMNS)
    .order("starts_on")
    .order("starts_at", { nullsFirst: true })
    .overrideTypes<EventRow[], { merge: false }>();
  if (error) return failure("calendar_new_failed", error);
  return success(data.map(toEvent));
}

/** The email addresses an announcement goes to: every account with one, except the author. */
export async function listRecipients(
  supabase: SupabaseClient,
  exceptUserId: string | null,
): Promise<ServiceResult<string[]>> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email")
    .not("email", "is", null)
    .overrideTypes<{ id: string; email: string }[], { merge: false }>();
  if (error) return failure("calendar_recipients_failed", error);
  return success(data.filter((profile) => profile.id !== exceptUserId).map((profile) => profile.email));
}

/** Records how the email went: all sent, or how many recipients were missed. */
export async function recordNotified(supabase: SupabaseClient, id: string, failed: number): Promise<ServiceResult> {
  const { error } = await supabase
    .from("calendar_events")
    .update({ notified_at: failed === 0 ? new Date().toISOString() : null, email_failed: failed })
    .eq("id", id);
  if (error) return failure("calendar_notified_failed", error);
  return success(undefined);
}
