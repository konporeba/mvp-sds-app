// Mirrors the public.app_role enum in supabase/migrations.
export type UserRole = "admin" | "caregiver";

export function isUserRole(value: unknown): value is UserRole {
  return value === "admin" || value === "caregiver";
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Administrator",
  caregiver: "Pracownik",
};

// Mirrors the public.room_kind enum.
export type RoomKind = "workshop" | "specialist";

export const ROOM_KINDS = ["workshop", "specialist"] as const satisfies readonly RoomKind[];

export const ROOM_KIND_LABELS: Record<RoomKind, string> = {
  workshop: "Pracownia",
  specialist: "Specjalista",
};

export interface Room {
  id: string;
  name: string;
  kind: RoomKind;
  archivedAt: string | null;
}

// Mirrors the public.decision_kind enum.
export type DecisionKind = "three_months" | "one_year" | "two_years";

export const DECISION_KINDS = ["three_months", "one_year", "two_years"] as const satisfies readonly DecisionKind[];

export const DECISION_KIND_LABELS: Record<DecisionKind, string> = {
  three_months: "3 miesiące",
  one_year: "1 rok",
  two_years: "2 lata",
};

/** Admin-only (participant_deadlines). Dates are calendar dates as YYYY-MM-DD. */
export interface ParticipantDeadlines {
  decisionKind: DecisionKind | null;
  decisionStart: string | null;
  decisionEnd: string | null;
  planEvaluationDue: string | null;
}

export interface Participant {
  id: string;
  firstName: string;
  lastName: string;
  groupId: string | null;
  groupName: string | null;
  archivedAt: string | null;
  deadlines: ParticipantDeadlines | null;
}

/** A group of participants that rotates through the workshops together. */
export interface ParticipantGroup {
  id: string;
  name: string;
}

/** A column of the rotation plan: a workshop, in plan order. */
export interface RotationWorkshop {
  roomId: string;
  name: string;
}

/** One cell of the plan: in `week`, the workshop `roomId` hosts `groupId`. */
export interface RotationCell {
  week: number;
  roomId: string;
  groupId: string;
}

/** The whole plan plus the hand-set current week (`setAt` is an ISO timestamp). */
export interface Rotation {
  weeks: number[];
  workshops: RotationWorkshop[];
  cells: RotationCell[];
  currentWeek: number | null;
  setAt: string | null;
}

/** A caregiver's account (public.profiles). Names are null for accounts made outside the app. */
export interface CaregiverAccount {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  workshopRoomId: string | null;
  workshopName: string | null;
}

// Mirrors the public.attendance_status enum.
export type AttendanceStatus = "present" | "absent";

export const ATTENDANCE_STATUSES = ["present", "absent"] as const satisfies readonly AttendanceStatus[];

/** Today's mark for a participant; `markedAt` is an ISO timestamp. No mark means "not checked yet". */
export interface AttendanceMark {
  status: AttendanceStatus;
  markedAt: string;
}

export interface WorkshopParticipant {
  id: string;
  firstName: string;
  lastName: string;
  groupName: string | null;
  mark: AttendanceMark | null;
}

/** One workshop's attendance screen: who belongs there this rotation week, with today's marks. */
export interface WorkshopAttendance {
  room: { id: string; name: string };
  week: number | null;
  weekStale: boolean;
  participants: WorkshopParticipant[];
}
