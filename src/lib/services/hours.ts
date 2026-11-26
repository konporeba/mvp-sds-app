import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { HoursInput } from "@/lib/schemas/hours";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { ActivityScope, ActivitySlot, RoomKind } from "@/types";

// The activity hours ("Godziny zajęć"): every user reads them; RLS lets only the admin write,
// also through copy_activity_hours(), which replaces the target days in one transaction.

const NOT_FOUND = "Nie znaleziono tych godzin. Odśwież stronę.";

const HOURS_ERRORS = {
  "23503": "Wybrana sala nie istnieje.",
  "23514": "Sprawdź godziny: koniec musi być po rozpoczęciu, a dzień od poniedziałku do piątku.",
  activity_hours_bad_day: "Wybierz dni od poniedziałku do piątku, inne niż kopiowany.",
};

interface SlotRow {
  id: string;
  weekday: number;
  starts_at: string;
  ends_at: string;
  scope: ActivityScope;
  title: string | null;
  room: { id: string; name: string; kind: RoomKind; archived_at: string | null } | null;
}

const COLUMNS = "id, weekday, starts_at, ends_at, scope, title, room:rooms(id, name, kind, archived_at)";

/** The database's "09:00:00" as the screens' "09:00". */
const hhmm = (time: string) => time.slice(0, 5);

function toSlot(row: SlotRow): ActivitySlot {
  return {
    id: row.id,
    weekday: row.weekday,
    startsAt: hhmm(row.starts_at),
    endsAt: hhmm(row.ends_at),
    scope: row.scope,
    title: row.title,
    room: row.room
      ? { id: row.room.id, name: row.room.name, kind: row.room.kind, archived: row.room.archived_at !== null }
      : null,
  };
}

function toRow(input: Omit<HoursInput, "days">, weekday: number) {
  return {
    weekday,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    scope: input.scope,
    room_id: input.roomId,
    title: input.title,
  };
}

/** Every slot of the week, in day and time order. */
export async function listHours(supabase: SupabaseClient): Promise<ServiceResult<ActivitySlot[]>> {
  const { data, error } = await supabase
    .from("activity_hours")
    .select(COLUMNS)
    .order("weekday")
    .order("starts_at")
    .order("ends_at")
    .overrideTypes<SlotRow[], { merge: false }>();
  if (error) return failure("hours_list_failed", error);
  return success(data.map(toSlot));
}

/** One slot per chosen day. */
export async function createHours(supabase: SupabaseClient, input: HoursInput): Promise<ServiceResult<number>> {
  const { error } = await supabase.from("activity_hours").insert(input.days.map((day) => toRow(input, day)));
  if (error) return failure("hours_save_failed", error, HOURS_ERRORS);
  return success(input.days.length);
}

/** Changes one slot; `input.days` holds the one day it moves to. */
export async function updateHours(
  supabase: SupabaseClient,
  id: string,
  input: HoursInput,
): Promise<ServiceResult<ActivitySlot>> {
  const { data, error } = await supabase
    .from("activity_hours")
    .update(toRow(input, input.days[0]))
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<SlotRow>();
  if (error) return failure("hours_save_failed", error, HOURS_ERRORS);
  if (!data) return { ok: false, message: NOT_FOUND };
  return success(toSlot(data));
}

export async function deleteHours(supabase: SupabaseClient, id: string): Promise<ServiceResult<number>> {
  const { data, error } = await supabase
    .from("activity_hours")
    .delete()
    .eq("id", id)
    .select("weekday")
    .maybeSingle<{ weekday: number }>();
  if (error) return failure("hours_delete_failed", error, HOURS_ERRORS);
  if (!data) return { ok: false, message: NOT_FOUND };
  return success(data.weekday);
}

interface Rpc {
  data: unknown;
  error: PostgrestError | null;
}

/** Replaces the target days' hours with the source day's; returns how many slots were copied. */
export async function copyDay(
  supabase: SupabaseClient,
  source: number,
  targets: number[],
): Promise<ServiceResult<number>> {
  const { data, error } = (await supabase.rpc("copy_activity_hours", { source, targets })) as unknown as Rpc;
  if (error) return failure("hours_copy_failed", error, HOURS_ERRORS);
  return success(typeof data === "number" ? data : 0);
}
