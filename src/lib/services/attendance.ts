import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { newestMoves, resolveLocation } from "@/lib/location";
import { facilityToday, isWeekStale, workshopFor } from "@/lib/rotation";
import type { MarkInput } from "@/lib/schemas/attendance";
import { listPickerRooms, listTodaysMoves } from "@/lib/services/moves";
import { listParticipants } from "@/lib/services/participants";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import { getRotation } from "@/lib/services/rotation";
import { listRooms } from "@/lib/services/rooms";
import type {
  AbsenceReason,
  AttendanceMark,
  AttendanceRoomKind,
  AttendanceStatus,
  Room,
  RoomKind,
  WorkshopAttendance,
  WorkshopParticipant,
  WorkshopVisitor,
} from "@/types";

// Today's attendance. Marks are one row per participant per day, written only through
// set_attendance() for today and for the participant's current rotation workshop (the
// database enforces both), also when tapped in a general hall or at activities outside the
// facility; every user reads them. An absent mark carries its type (absence_reason).

export const ROOM_CHANGED = "Plan zajęć się zmienił — odśwież listę.";
export const PARTICIPANT_ARCHIVED = "Ten uczestnik jest zarchiwizowany.";

export const MARK_TARGET_MISSING = "Nie znaleziono uczestnika albo pracowni.";
export const MARK_TOO_OLD = "Ta zmiana jest za stara, żeby ją zapisać.";

const MARK_ERRORS = {
  attendance_room_not_current: ROOM_CHANGED,
  attendance_participant_archived: PARTICIPANT_ARCHIVED,
  attendance_too_old: MARK_TOO_OLD,
  "23503": MARK_TARGET_MISSING,
};

/** The HTTP status for a message setAttendance can return; anything else is a server failure. */
const MARK_ERROR_STATUS: Record<string, number> = {
  [ROOM_CHANGED]: 409,
  [PARTICIPANT_ARCHIVED]: 422,
  [MARK_TOO_OLD]: 422,
  [MARK_TARGET_MISSING]: 404,
};

export function markErrorStatus(message: string) {
  return MARK_ERROR_STATUS[message] ?? 500;
}

interface MarkRow {
  participant_id: string;
  status: AttendanceStatus;
  absence_reason: AbsenceReason | null;
  marked_at: string;
}

function toMark(row: Omit<MarkRow, "participant_id">): AttendanceMark {
  return { status: row.status, markedAt: row.marked_at, absenceReason: row.absence_reason };
}

const collator = new Intl.Collator("pl");

function hasAttendanceScreen<T extends { kind: RoomKind }>(room: T): room is T & { kind: AttendanceRoomKind } {
  return room.kind === "workshop" || room.kind === "general" || room.kind === "outside";
}

const SCREEN_ORDER: Record<AttendanceRoomKind, number> = { general: 0, workshop: 1, outside: 2 };

/**
 * Active rooms with an attendance screen, for the switcher and the picker: halls first, then
 * workshops, then activities outside the facility, each kind in the order listRooms gives.
 */
export async function listAttendanceRooms(
  supabase: SupabaseClient,
): Promise<ServiceResult<(Room & { kind: AttendanceRoomKind })[]>> {
  const result = await listRooms(supabase);
  if (!result.ok) return result;
  return success(
    result.data
      .filter(
        (room): room is Room & { kind: AttendanceRoomKind } => hasAttendanceScreen(room) && room.archivedAt === null,
      )
      .sort((a, b) => SCREEN_ORDER[a.kind] - SCREEN_ORDER[b.kind]),
  );
}

/**
 * One room's list with today's marks. A workshop lists participants whose group the plan puts in
 * the room in the current week; a general hall lists every active participant; activities outside
 * the facility list everyone whose newest move today put them there. In a hall and outside, each
 * comes with their own workshop, where their mark is stored. Null when the room has no attendance
 * screen, or is not active. A stale week still uses the last set week (the database accepts marks
 * for it); with no week set a workshop's list is empty and nobody in the hall can be marked.
 */
export async function getWorkshopAttendance(
  supabase: SupabaseClient,
  roomId: string,
): Promise<ServiceResult<WorkshopAttendance | null>> {
  const [rooms, rotation, participants, marks, moves] = await Promise.all([
    listPickerRooms(supabase),
    getRotation(supabase),
    listParticipants(supabase, { archived: false }),
    supabase
      .from("attendance_marks")
      .select("participant_id, status, absence_reason, marked_at")
      .eq("day", facilityToday())
      .overrideTypes<MarkRow[], { merge: false }>(),
    listTodaysMoves(supabase),
  ]);
  if (!rooms.ok) return rooms;
  if (!rotation.ok) return rotation;
  if (!participants.ok) return participants;
  if (!moves.ok) return moves;
  if (marks.error) return failure("attendance_list_failed", marks.error);

  const room = rooms.data.filter(hasAttendanceScreen).find((r) => r.id === roomId);
  if (!room) return success(null);
  const hall = room.kind === "general";
  const outside = room.kind === "outside";

  const week = rotation.data.currentWeek;
  const roomsById = new Map(rooms.data.map((r) => [r.id, r]));
  const newest = newestMoves(moves.data);
  const markByParticipant = new Map<string, AttendanceMark>(marks.data.map((row) => [row.participant_id, toMark(row)]));

  const listed: WorkshopParticipant[] = [];
  const visitors: WorkshopVisitor[] = [];
  for (const p of participants.data) {
    const homeRoomId =
      week !== null && p.groupId ? (workshopFor(rotation.data, p.groupId, week)?.roomId ?? null) : null;
    const mark = markByParticipant.get(p.id) ?? null;
    const { location, away } = resolveLocation({
      homeRoomId,
      move: newest.get(p.id),
      rooms: roomsById,
      status: mark?.status ?? null,
    });
    // Outside, everyone listed was moved here, absent or not: from here they are not away.
    const movedHere = location.roomId === roomId && location.movedAt !== null;
    if (outside ? movedHere : hall || homeRoomId === roomId) {
      const home = homeRoomId ? roomsById.get(homeRoomId) : undefined;
      const workshop = home ? { id: home.id, name: home.name } : null;
      listed.push({
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        groupName: p.groupName,
        workshop,
        mark,
        away: outside ? null : away,
      });
    } else if (outside) {
      continue;
    } else if (location.roomId === roomId && mark?.status !== "absent" && location.movedAt) {
      visitors.push({
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        groupName: p.groupName,
        movedAt: location.movedAt,
      });
    }
  }
  const byName = (a: { lastName: string; firstName: string }, b: { lastName: string; firstName: string }) =>
    collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName);

  return success({
    asOf: new Date().toISOString(),
    room: { id: room.id, name: room.name, kind: room.kind },
    week,
    weekStale: isWeekStale(rotation.data),
    participants: listed.sort(byName),
    visitors: visitors.sort(byName),
    rooms: rooms.data,
  });
}

/**
 * Marks attendance; a null status clears it. Returns the mark stored afterwards, or null when
 * there is none. Without `tappedAt` this is today's mark. With it (a mark from the offline
 * queue) the mark is for the day it was tapped and an older tap never replaces a newer one,
 * so the result is read back: it may differ from what was sent.
 */
export async function setAttendance(
  supabase: SupabaseClient,
  input: MarkInput,
): Promise<ServiceResult<AttendanceMark | null>> {
  if (input.tappedAt) {
    const { error } = await supabase.rpc("set_attendance_at", {
      p_participant_id: input.participantId,
      p_room_id: input.roomId,
      p_status: input.status,
      p_tapped_at: input.tappedAt,
      p_absence_reason: input.absenceReason ?? null,
    });
    if (error) return failure("attendance_save_failed", error, MARK_ERRORS);
    // The database records a tap from a fast device clock at the server's now, so its day too.
    const tapped = new Date(Math.min(Date.parse(input.tappedAt), Date.now()));
    const stored = await supabase
      .from("attendance_marks")
      .select("status, absence_reason, marked_at")
      .eq("participant_id", input.participantId)
      .eq("day", facilityToday(tapped))
      .maybeSingle<Omit<MarkRow, "participant_id">>();
    if (stored.error) return failure("attendance_save_failed", stored.error, MARK_ERRORS);
    return success(stored.data ? toMark(stored.data) : null);
  }

  // The client is untyped, so the function's timestamptz result arrives as unknown.
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("set_attendance", {
    p_participant_id: input.participantId,
    p_room_id: input.roomId,
    p_status: input.status,
    p_absence_reason: input.absenceReason ?? null,
  });
  if (response.error) return failure("attendance_save_failed", response.error, MARK_ERRORS);
  if (input.status === null || typeof response.data !== "string") return success(null);
  const absenceReason = input.status === "absent" ? (input.absenceReason ?? null) : null;
  return success({ status: input.status, markedAt: response.data, absenceReason });
}
