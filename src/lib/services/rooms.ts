import type { SupabaseClient } from "@supabase/supabase-js";
import type { RoomInput } from "@/lib/schemas/rooms";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { Room, RoomKind } from "@/types";

const NOT_FOUND = "Nie znaleziono pokoju.";

const ROOM_ERRORS = {
  "23505": "Pokój o tej nazwie już istnieje.",
  "23503":
    "Nie można usunąć — pokój jest w użyciu (w planie zajęć, u pracowników albo w historii). Zarchiwizuj go albo najpierw usuń z planu.",
  room_archive_in_rotation: "Ta pracownia jest w planie zajęć. Najpierw usuń ją z planu.",
  room_kind_in_rotation: "Ta pracownia jest w planie zajęć, więc nie może zostać pokojem specjalisty.",
  room_kind_assigned: "Ta pracownia jest przypisana pracownikom. Najpierw zmień ich pracownię.",
};

interface RoomRow {
  id: string;
  name: string;
  kind: RoomKind;
  archived_at: string | null;
}

const COLUMNS = "id, name, kind, archived_at";

const collator = new Intl.Collator("pl");

function toRoom(row: RoomRow): Room {
  return { id: row.id, name: row.name, kind: row.kind, archivedAt: row.archived_at };
}

/** Active and archived rooms (archived only reach the admin, per RLS), sorted by name. */
export async function listRooms(supabase: SupabaseClient): Promise<ServiceResult<Room[]>> {
  const { data, error } = await supabase.from("rooms").select(COLUMNS).overrideTypes<RoomRow[], { merge: false }>();
  if (error) return failure("room_list_failed", error);
  return success(data.map(toRoom).sort((a, b) => collator.compare(a.name, b.name)));
}

export async function getRoom(supabase: SupabaseClient, id: string): Promise<ServiceResult<Room | null>> {
  const { data, error } = await supabase.from("rooms").select(COLUMNS).eq("id", id).maybeSingle<RoomRow>();
  if (error) return failure("room_get_failed", error);
  return success(data ? toRoom(data) : null);
}

export async function createRoom(supabase: SupabaseClient, input: RoomInput): Promise<ServiceResult<Room>> {
  const { data, error } = await supabase.from("rooms").insert(input).select(COLUMNS).single<RoomRow>();
  if (error) return failure("room_save_failed", error, ROOM_ERRORS);
  return success(toRoom(data));
}

export async function updateRoom(supabase: SupabaseClient, id: string, input: RoomInput): Promise<ServiceResult<Room>> {
  return updateOne(supabase, id, input);
}

export async function archiveRoom(supabase: SupabaseClient, id: string): Promise<ServiceResult<Room>> {
  return updateOne(supabase, id, { archived_at: new Date().toISOString() });
}

export async function restoreRoom(supabase: SupabaseClient, id: string): Promise<ServiceResult<Room>> {
  return updateOne(supabase, id, { archived_at: null });
}

export async function deleteRoom(supabase: SupabaseClient, id: string): Promise<ServiceResult<Room>> {
  const { data, error } = await supabase.from("rooms").delete().eq("id", id).select(COLUMNS).maybeSingle<RoomRow>();
  if (error) return failure("room_delete_failed", error, ROOM_ERRORS);
  return data ? success(toRoom(data)) : { ok: false, message: NOT_FOUND };
}

async function updateOne(
  supabase: SupabaseClient,
  id: string,
  values: Partial<Omit<RoomRow, "id">>,
): Promise<ServiceResult<Room>> {
  const { data, error } = await supabase
    .from("rooms")
    .update(values)
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<RoomRow>();
  if (error) return failure("room_save_failed", error, ROOM_ERRORS);
  return data ? success(toRoom(data)) : { ok: false, message: NOT_FOUND };
}
