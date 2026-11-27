import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { isCorrectable } from "@/lib/attendance-correction";
import { monthStart } from "@/lib/attendance-months";
import type { CorrectionMark } from "@/lib/schemas/attendance-correction";
import { MARK_TARGET_MISSING, PARTICIPANT_ARCHIVED } from "@/lib/services/attendance";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { AbsenceReason, AttendanceStatus, CorrectionDay, CorrectionGroup, MonthDay } from "@/types";

// The admin's late attendance correction. Every rule (admin only, weekdays from the 1st of the
// previous month to today, not before the participant was added, the workshop the mark is stored
// in) is in the database functions admin_set_attendance_many(), attendance_day() and
// attendance_month_days(); this maps their rows.

export const DAY_OUTSIDE_WINDOW = "Można poprawiać tylko bieżący i poprzedni miesiąc.";
export const DAY_WEEKEND = "W weekendy ŚDS jest nieczynny.";
export const NO_WORKSHOP = "Grupa uczestnika nie ma pracowni w planie tego dnia.";
export const ADMIN_ONLY = "Tylko administrator może poprawiać obecność.";
export const BEFORE_JOINING = "Uczestnik został dodany później niż ten dzień.";
export const ALREADY_MARKED = "Ktoś już oznaczył tę osobę w międzyczasie.";

const CORRECTION_ERRORS = {
  attendance_day_outside_window: DAY_OUTSIDE_WINDOW,
  attendance_day_weekend: DAY_WEEKEND,
  attendance_no_workshop: NO_WORKSHOP,
  attendance_before_joining: BEFORE_JOINING,
  attendance_already_marked: ALREADY_MARKED,
  attendance_participant_archived: PARTICIPANT_ARCHIVED,
  "23503": MARK_TARGET_MISSING,
  "42501": ADMIN_ONLY,
};

/** Messages that are a rule of the correction, not a failure of the server. */
export const CORRECTION_RULE_MESSAGES = new Set(Object.values(CORRECTION_ERRORS));

interface DayRow {
  participant_id: string;
  first_name: string;
  last_name: string;
  archived: boolean;
  group_id: string | null;
  group_name: string | null;
  room_id: string | null;
  room_name: string | null;
  status: AttendanceStatus | null;
  absence_reason: AbsenceReason | null;
  marked_at: string | null;
  marked_by_first_name: string | null;
  marked_by_last_name: string | null;
}

interface MarkResultRow {
  participant_id: string;
  error_code: string | null;
  error_message: string | null;
}

interface MonthDayRow {
  day: string;
  present: number;
  absent: number;
  unmarked: number;
  editable: boolean;
}

const collator = new Intl.Collator("pl", { numeric: true });

function markerName(row: DayRow) {
  const name = [row.marked_by_first_name, row.marked_by_last_name].filter(Boolean).join(" ");
  return name || null;
}

/**
 * The day's list, grouped by group name (those without a group last), each group by last then
 * first name, as the monthly report. `editable` follows the correction window.
 */
export async function getCorrectionDay(
  supabase: SupabaseClient,
  day: string,
  today: string,
): Promise<ServiceResult<CorrectionDay>> {
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("attendance_day", {
    p_day: day,
  });
  if (response.error) return failure("attendance_day_failed", response.error, CORRECTION_ERRORS);

  const groups = new Map<string | null, CorrectionGroup>();
  for (const row of response.data as DayRow[]) {
    const group = groups.get(row.group_id) ?? { groupId: row.group_id, groupName: row.group_name, participants: [] };
    group.participants.push({
      id: row.participant_id,
      firstName: row.first_name,
      lastName: row.last_name,
      archived: row.archived,
      workshop: row.room_id ? { id: row.room_id, name: row.room_name ?? "—" } : null,
      mark:
        row.status && row.marked_at
          ? { status: row.status, markedAt: row.marked_at, absenceReason: row.absence_reason }
          : null,
      markedBy: row.status ? markerName(row) : null,
    });
    groups.set(row.group_id, group);
  }

  const sorted = [...groups.values()].sort((a, b) => {
    if (a.groupName === null) return 1;
    if (b.groupName === null) return -1;
    return collator.compare(a.groupName, b.groupName);
  });
  for (const group of sorted) {
    group.participants.sort(
      (a, b) => collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName),
    );
  }
  return success({ day, editable: isCorrectable(day, today), groups: sorted });
}

/** Every weekday of the month ("YYYY-MM") up to today, with its counts. */
export async function getMonthDays(supabase: SupabaseClient, month: string): Promise<ServiceResult<MonthDay[]>> {
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("attendance_month_days", {
    p_month: monthStart(month),
  });
  if (response.error) return failure("attendance_month_days_failed", response.error, CORRECTION_ERRORS);
  return success(
    (response.data as MonthDayRow[]).map((row) => ({
      day: row.day,
      present: row.present,
      absent: row.absent,
      unmarked: row.unmarked,
      editable: row.editable,
    })),
  );
}

export type CorrectionResult =
  { participantId: string; ok: true } | { participantId: string; ok: false; message: string };
export type CorrectionRefusal = Extract<CorrectionResult, { ok: false }>;

export function isRefusal(result: CorrectionResult): result is CorrectionRefusal {
  return !result.ok;
}

function refusal(participantId: string, error: { code: string; message: string }): CorrectionResult {
  const result = failure("attendance_correction_failed", error as PostgrestError, CORRECTION_ERRORS);
  return { participantId, ok: false, message: result.ok ? "" : result.message };
}

/**
 * Saves the marks in one database call (one request from the Worker, whatever the list's size);
 * each mark is answered on its own, so one refused mark does not stop the others. With
 * `onlyUnmarked` a participant who already has a mark that day is left as they are. The results
 * keep the order of `marks`.
 */
export async function correctAttendance(
  supabase: SupabaseClient,
  day: string,
  marks: CorrectionMark[],
  { onlyUnmarked = false }: { onlyUnmarked?: boolean } = {},
): Promise<CorrectionResult[]> {
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("admin_set_attendance_many", {
    p_day: day,
    p_marks: marks.map((mark) => ({
      participantId: mark.participantId,
      status: mark.status,
      absenceReason: mark.status === "absent" ? (mark.absenceReason ?? null) : null,
    })),
    p_only_unmarked: onlyUnmarked,
  });
  if (response.error) {
    const whole = refusal("", response.error);
    return marks.map((mark) => ({ ...whole, participantId: mark.participantId }));
  }

  const answers = new Map((response.data as MarkResultRow[]).map((row) => [row.participant_id, row]));
  return marks.map((mark): CorrectionResult => {
    const answer = answers.get(mark.participantId);
    if (!answer) return refusal(mark.participantId, { code: "", message: "no answer for this mark" });
    if (answer.error_code === null) return { participantId: mark.participantId, ok: true };
    return refusal(mark.participantId, { code: answer.error_code, message: answer.error_message ?? "" });
  });
}
