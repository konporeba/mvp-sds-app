import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { facilityToday, isWeekStale, workshopFor } from "@/lib/rotation";
import type { MarkInput } from "@/lib/schemas/attendance";
import { listParticipants } from "@/lib/services/participants";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import { getRotation } from "@/lib/services/rotation";
import { listRooms } from "@/lib/services/rooms";
import type { AttendanceMark, AttendanceStatus, Room, WorkshopAttendance } from "@/types";

// Today's attendance. Marks are one row per participant per day, written only through
// set_attendance() for today and for the participant's current rotation workshop (the
// database enforces both); every user reads them.

export const ROOM_CHANGED = "Plan zajęć się zmienił — odśwież listę.";
export const PARTICIPANT_ARCHIVED = "Ten uczestnik jest zarchiwizowany.";

export const MARK_TARGET_MISSING = "Nie znaleziono uczestnika albo pracowni.";

const MARK_ERRORS = {
  attendance_room_not_current: ROOM_CHANGED,
  attendance_participant_archived: PARTICIPANT_ARCHIVED,
  "23503": MARK_TARGET_MISSING,
};

/** The HTTP status for a message setAttendance can return; anything else is a server failure. */
const MARK_ERROR_STATUS: Record<string, number> = {
  [ROOM_CHANGED]: 409,
  [PARTICIPANT_ARCHIVED]: 422,
  [MARK_TARGET_MISSING]: 404,
};

export function markErrorStatus(message: string) {
  return MARK_ERROR_STATUS[message] ?? 500;
}

interface MarkRow {
  participant_id: string;
  status: AttendanceStatus;
  marked_at: string;
}

const collator = new Intl.Collator("pl");

/** Active workshops by name: the switcher and the picker. */
export async function listWorkshops(supabase: SupabaseClient): Promise<ServiceResult<Room[]>> {
  const result = await listRooms(supabase);
  if (!result.ok) return result;
  return success(result.data.filter((room) => room.kind === "workshop" && room.archivedAt === null));
}

/**
 * One workshop's list: participants whose group the plan puts in the room in the current week,
 * with today's marks. Null when the room is not an active workshop. A stale week still lists
 * the last set week (the database accepts marks for it); with no week set the list is empty.
 */
export async function getWorkshopAttendance(
  supabase: SupabaseClient,
  roomId: string,
): Promise<ServiceResult<WorkshopAttendance | null>> {
  const [workshops, rotation, participants, marks] = await Promise.all([
    listWorkshops(supabase),
    getRotation(supabase),
    listParticipants(supabase, { archived: false }),
    supabase
      .from("attendance_marks")
      .select("participant_id, status, marked_at")
      .eq("day", facilityToday())
      .overrideTypes<MarkRow[], { merge: false }>(),
  ]);
  if (!workshops.ok) return workshops;
  if (!rotation.ok) return rotation;
  if (!participants.ok) return participants;
  if (marks.error) return failure("attendance_list_failed", marks.error);

  const room = workshops.data.find((r) => r.id === roomId);
  if (!room) return success(null);

  const week = rotation.data.currentWeek;
  const markByParticipant = new Map<string, AttendanceMark>(
    marks.data.map((row) => [row.participant_id, { status: row.status, markedAt: row.marked_at }]),
  );
  const here =
    week === null
      ? []
      : participants.data.filter((p) => p.groupId && workshopFor(rotation.data, p.groupId, week)?.roomId === roomId);

  return success({
    room: { id: room.id, name: room.name },
    week,
    weekStale: isWeekStale(rotation.data),
    participants: here
      .map((p) => ({
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        groupName: p.groupName,
        mark: markByParticipant.get(p.id) ?? null,
      }))
      .sort((a, b) => collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName)),
  });
}

/** Marks today's attendance; a null status clears it. Returns the new mark, or null when cleared. */
export async function setAttendance(
  supabase: SupabaseClient,
  input: MarkInput,
): Promise<ServiceResult<AttendanceMark | null>> {
  // The client is untyped, so the function's timestamptz result arrives as unknown.
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("set_attendance", {
    p_participant_id: input.participantId,
    p_room_id: input.roomId,
    p_status: input.status,
  });
  if (response.error) return failure("attendance_save_failed", response.error, MARK_ERRORS);
  if (input.status === null || typeof response.data !== "string") return success(null);
  return success({ status: input.status, markedAt: response.data });
}
