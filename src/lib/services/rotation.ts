import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { Rotation, RotationCell } from "@/types";

// The weekly workshop rotation: weeks, columns (workshops), cells (week × workshop → group)
// and today's week, which the database counts on every Monday from the anchor the admin set
// (public.current_rotation_week()). Every user reads it; RLS lets only the admin write.

const ROTATION_ERRORS = {
  "23505": "Grupa może mieć tylko jedną pracownię w tygodniu.",
  "23503": "Wybrana pracownia, grupa albo tydzień nie istnieje.",
  rotation_room_not_workshop: "W planie mogą być tylko pracownie, nie pokoje specjalistów.",
  rotation_room_archived: "Wybrana pracownia jest zarchiwizowana. Najpierw ją przywróć.",
  rotation_week_not_next: "Nowy tydzień musi następować po ostatnim.",
  rotation_week_not_last: "Usunąć można tylko ostatni tydzień.",
};

interface WorkshopRow {
  room_id: string;
  room: { name: string } | null;
}

interface CellRow {
  week: number;
  room_id: string;
  group_id: string;
}

interface StateRow {
  anchor_monday: string | null;
}

interface Rpc {
  data: unknown;
  error: PostgrestError | null;
}

export async function getRotation(supabase: SupabaseClient): Promise<ServiceResult<Rotation>> {
  const [weeks, workshops, cells, state, week] = await Promise.all([
    supabase
      .from("rotation_weeks")
      .select("number")
      .order("number")
      .overrideTypes<{ number: number }[], { merge: false }>(),
    supabase
      .from("rotation_workshops")
      .select("room_id, room:rooms(name)")
      .order("position")
      .overrideTypes<WorkshopRow[], { merge: false }>(),
    supabase.from("rotation_slots").select("week, room_id, group_id").overrideTypes<CellRow[], { merge: false }>(),
    supabase.from("rotation_state").select("anchor_monday").maybeSingle<StateRow>(),
    supabase.rpc("current_rotation_week") as unknown as Promise<Rpc>,
  ]);
  // Checked one by one so each result's data narrows to non-null.
  if (weeks.error) return failure("rotation_get_failed", weeks.error);
  if (workshops.error) return failure("rotation_get_failed", workshops.error);
  if (cells.error) return failure("rotation_get_failed", cells.error);
  if (state.error) return failure("rotation_get_failed", state.error);
  if (week.error) return failure("rotation_get_failed", week.error);
  const currentWeek = typeof week.data === "number" ? week.data : null;
  return success({
    weeks: weeks.data.map((row) => row.number),
    workshops: workshops.data.map((row) => ({ roomId: row.room_id, name: row.room?.name ?? "—" })),
    cells: cells.data.map((row) => ({ week: row.week, roomId: row.room_id, groupId: row.group_id })),
    currentWeek,
    since: currentWeek === null ? null : (state.data?.anchor_monday ?? null),
  });
}

/** Replaces every cell of the plan in one transaction (so swaps never clash). */
export async function saveGrid(supabase: SupabaseClient, cells: RotationCell[]): Promise<ServiceResult> {
  const response: Rpc = await supabase.rpc("save_rotation_grid", {
    p_cells: cells.map((c) => ({ week: c.week, room_id: c.roomId, group_id: c.groupId })),
  });
  if (response.error) return failure("rotation_grid_save_failed", response.error, ROTATION_ERRORS);
  return success(undefined);
}

/** Sets the plan's columns to exactly these workshops, in order; dropped columns lose their cells. */
export async function setWorkshops(supabase: SupabaseClient, roomIds: string[]): Promise<ServiceResult> {
  const response: Rpc = await supabase.rpc("set_rotation_workshops", { p_room_ids: roomIds });
  if (response.error) return failure("rotation_workshops_save_failed", response.error, ROTATION_ERRORS);
  return success(undefined);
}

/** Appends week N+1. */
export async function addWeek(supabase: SupabaseClient, rotation: Rotation): Promise<ServiceResult> {
  const next = (rotation.weeks.at(-1) ?? 0) + 1;
  const { error } = await supabase.from("rotation_weeks").insert({ number: next });
  // A duplicate here means the week was just added (e.g. a second click), not a group clash.
  if (error) {
    return failure("rotation_week_save_failed", error, {
      ...ROTATION_ERRORS,
      "23505": "Ten tydzień został już dodany — odśwież stronę.",
    });
  }
  return success(undefined);
}

/** Removes the last week with its cells; the database clears today's week if it was that one. */
export async function removeLastWeek(supabase: SupabaseClient, rotation: Rotation): Promise<ServiceResult> {
  const last = rotation.weeks.at(-1);
  if (last === undefined) return { ok: false, message: "Plan nie ma tygodni do usunięcia." };
  const { error } = await supabase.from("rotation_weeks").delete().eq("number", last);
  if (error) return failure("rotation_week_save_failed", error, ROTATION_ERRORS);
  return success(undefined);
}

/** Corrects today's week: the database counts on from it, starting this Monday. */
export async function setCurrentWeek(supabase: SupabaseClient, week: number): Promise<ServiceResult> {
  const response: Rpc = await supabase.rpc("set_rotation_week", { p_week: week });
  if (response.error) return failure("rotation_week_set_failed", response.error, ROTATION_ERRORS);
  return success(undefined);
}
