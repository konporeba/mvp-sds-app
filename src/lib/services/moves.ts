import type { SupabaseClient } from "@supabase/supabase-js";
import { newestMoves, pickerRooms, resolveLocation, type MoveRow } from "@/lib/location";
import { facilityToday, isWeekStale, workshopFor } from "@/lib/rotation";
import type { MoveInput } from "@/lib/schemas/moves";
import { listParticipants } from "@/lib/services/participants";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import { getRotation } from "@/lib/services/rotation";
import { listRooms } from "@/lib/services/rooms";
import type { AttendanceStatus, LiveLocations, ParticipantMove, PickerRoom } from "@/types";

// Where participants are today. Moves are an append-only log (participant_moves) written
// only for today, as the signed-in user; every user reads it. The newest move overrides the
// rotation plan (see src/lib/location.ts).

export const PARTICIPANT_ARCHIVED = "Ten uczestnik jest zarchiwizowany.";
export const ROOM_ARCHIVED = "Ten pokój jest zarchiwizowany — odśwież listę.";
export const MOVE_TARGET_MISSING = "Nie znaleziono uczestnika albo pokoju.";

const MOVE_ERRORS = {
  move_participant_archived: PARTICIPANT_ARCHIVED,
  move_room_archived: ROOM_ARCHIVED,
  "23503": MOVE_TARGET_MISSING,
};

const MOVE_ERROR_STATUS: Record<string, number> = {
  [PARTICIPANT_ARCHIVED]: 422,
  [ROOM_ARCHIVED]: 422,
  [MOVE_TARGET_MISSING]: 404,
};

/** The HTTP status for a message moveParticipant can return; anything else is a server failure. */
export function moveErrorStatus(message: string) {
  return MOVE_ERROR_STATUS[message] ?? 500;
}

interface MoveDbRow {
  id: number;
  participant_id: string;
  room_id: string | null;
  moved_at: string;
}

/** Today's moves, all participants. */
export async function listTodaysMoves(supabase: SupabaseClient): Promise<ServiceResult<MoveRow[]>> {
  const { data, error } = await supabase
    .from("participant_moves")
    .select("id, participant_id, room_id, moved_at")
    .eq("day", facilityToday())
    .overrideTypes<MoveDbRow[], { merge: false }>();
  if (error) return failure("move_list_failed", error);
  return success(
    data.map((row) => ({
      id: row.id,
      participantId: row.participant_id,
      roomId: row.room_id,
      movedAt: row.moved_at,
    })),
  );
}

/** Active rooms (the admin's list also holds archived ones), for the picker and for resolving locations. */
export async function listPickerRooms(supabase: SupabaseClient): Promise<ServiceResult<PickerRoom[]>> {
  const result = await listRooms(supabase);
  if (!result.ok) return result;
  return success(
    pickerRooms(
      result.data
        .filter((room) => room.archivedAt === null)
        .map((room) => ({ id: room.id, name: room.name, kind: room.kind })),
    ),
  );
}

/** Logs a move to a room, or a return to the plan when `roomId` is null. */
export async function moveParticipant(
  supabase: SupabaseClient,
  input: MoveInput,
): Promise<ServiceResult<ParticipantMove>> {
  const { data, error } = await supabase
    .from("participant_moves")
    .insert({ participant_id: input.participantId, room_id: input.roomId })
    .select("moved_at")
    .single<{ moved_at: string }>();
  if (error) return failure("move_save_failed", error, MOVE_ERRORS);
  return success({ roomId: input.roomId, movedAt: data.moved_at });
}

/** Everyone active and where they are now (FR-011). */
export async function getLocations(supabase: SupabaseClient): Promise<ServiceResult<LiveLocations>> {
  const [rooms, rotation, participants, moves, marks] = await Promise.all([
    listPickerRooms(supabase),
    getRotation(supabase),
    listParticipants(supabase, { archived: false }),
    listTodaysMoves(supabase),
    supabase
      .from("attendance_marks")
      .select("participant_id, status")
      .eq("day", facilityToday())
      .overrideTypes<{ participant_id: string; status: AttendanceStatus }[], { merge: false }>(),
  ]);
  if (!rooms.ok) return rooms;
  if (!rotation.ok) return rotation;
  if (!participants.ok) return participants;
  if (!moves.ok) return moves;
  if (marks.error) return failure("location_marks_failed", marks.error);

  const week = rotation.data.currentWeek;
  const roomsById = new Map(rooms.data.map((room) => [room.id, room]));
  const newest = newestMoves(moves.data);
  const statusByParticipant = new Map(marks.data.map((row) => [row.participant_id, row.status]));

  return success({
    week,
    weekStale: isWeekStale(rotation.data),
    rooms: rooms.data,
    participants: participants.data.map((p) => {
      const homeRoomId =
        week !== null && p.groupId ? (workshopFor(rotation.data, p.groupId, week)?.roomId ?? null) : null;
      const status = statusByParticipant.get(p.id) ?? null;
      return {
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        groupName: p.groupName,
        status,
        location: resolveLocation({ homeRoomId, move: newest.get(p.id), rooms: roomsById, status }).location,
        home: homeRoomId ? (roomsById.get(homeRoomId) ?? null) : null,
      };
    }),
  });
}
