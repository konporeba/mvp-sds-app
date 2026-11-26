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
export type RoomKind = "workshop" | "specialist" | "general" | "outside";

export const ROOM_KINDS = ["workshop", "specialist", "general", "outside"] as const satisfies readonly RoomKind[];

export const ROOM_KIND_LABELS: Record<RoomKind, string> = {
  workshop: "Pracownia",
  specialist: "Specjalista",
  general: "Zajęcia wspólne",
  outside: "Zajęcia poza ŚDS",
};

/** A room in a sentence ("Dodano pracownię „X”", "Edycja pokoju specjalisty"): what it is for its kind. */
export const ROOM_NOUNS: Record<RoomKind, { nominative: string; accusative: string; genitive: string }> = {
  workshop: { nominative: "Pracownia", accusative: "pracownię", genitive: "pracowni" },
  specialist: { nominative: "Pokój specjalisty", accusative: "pokój specjalisty", genitive: "pokoju specjalisty" },
  general: { nominative: "Zajęcia wspólne", accusative: "zajęcia wspólne", genitive: "zajęć wspólnych" },
  outside: { nominative: "Zajęcia poza ŚDS", accusative: "zajęcia poza ŚDS", genitive: "zajęć poza ŚDS" },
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

/** A calendar event (S-08). Dates are YYYY-MM-DD, times HH:MM in the facility's wall-clock time. */
export interface CalendarEvent {
  id: string;
  title: string;
  startsOn: string;
  startsAt: string | null;
  endsAt: string | null;
  note: string | null;
  /** Set by the database when the event was (re)announced; null for an event dated in the past. */
  announcedAt: string | null;
  announcedBy: string | null;
  announceKind: "new" | "changed" | null;
  /** When every recipient's email was sent; null until then. */
  notifiedAt: string | null;
  /** How many recipients the last send missed. */
  emailFailed: number;
}

export type ReminderKind = "decision" | "plan_evaluation";
export type ReminderStage = "month" | "week";

/** A reminder about a participant's current decision end or plan evaluation date (admin only). */
export interface OpenReminder {
  id: number;
  participantId: string;
  firstName: string;
  lastName: string;
  kind: ReminderKind;
  stage: ReminderStage;
  /** The deadline the reminder is about, YYYY-MM-DD. */
  dueDate: string;
  emailedAt: string | null;
  emailAttempts: number;
  lastError: string | null;
}

/** The latest run of the reminder job; `stale` when none finished recently. */
export interface ReminderHealth {
  lastRunAt: string | null;
  stale: boolean;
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

/**
 * The whole plan plus today's week, counted by the database from the anchor ("week N started on
 * Monday `since`", YYYY-MM-DD); both null until the admin sets a week.
 */
export interface Rotation {
  weeks: number[];
  workshops: RotationWorkshop[];
  cells: RotationCell[];
  currentWeek: number | null;
  since: string | null;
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

// Mirrors the public.absence_reason enum: the type of an absent mark.
export type AbsenceReason = "sick" | "excused" | "other";

/** In the order the picker offers them. */
export const ABSENCE_REASONS = ["sick", "excused", "other"] as const satisfies readonly AbsenceReason[];

export const ABSENCE_REASON_LABELS: Record<AbsenceReason, string> = {
  sick: "Chorobowe",
  excused: "Usprawiedliwione",
  other: "Inne",
};

/** Today's mark for a participant; `markedAt` is an ISO timestamp. No mark means "not checked yet". */
export interface AttendanceMark {
  status: AttendanceStatus;
  markedAt: string;
  /**
   * The type of an absence; null for a present mark and for an absence recorded without one
   * (before types existed). Missing from a copy cached before then: treat that as null.
   */
  absenceReason?: AbsenceReason | null;
}

/** The rooms with an attendance screen. */
export type AttendanceRoomKind = Exclude<RoomKind, "specialist">;

/** An active room as the move picker lists it. */
export interface PickerRoom {
  id: string;
  name: string;
  kind: RoomKind;
}

/** The newest move today names a room other than the participant's own workshop. */
export interface AwayInfo {
  roomId: string;
  roomName: string;
  roomKind: RoomKind;
  movedAt: string;
}

export interface WorkshopParticipant {
  id: string;
  firstName: string;
  lastName: string;
  groupName: string | null;
  /** Their own workshop this rotation week, where the mark is stored; null when the plan has none. */
  workshop: { id: string; name: string } | null;
  mark: AttendanceMark | null;
  away: AwayInfo | null;
}

/** Someone moved into this workshop from elsewhere; read-only here (marks stay in their own workshop). */
export interface WorkshopVisitor {
  id: string;
  firstName: string;
  lastName: string;
  groupName: string | null;
  movedAt: string;
}

/**
 * One room's attendance screen with today's marks: for a workshop, who belongs there this rotation
 * week; for a general hall, every active participant.
 */
export interface WorkshopAttendance {
  /** When the server read it (ISO): tells an older copy kept by the service worker from fresh data. */
  asOf: string;
  /** `kind` may be missing from a copy cached before halls existed: treat that as a workshop. */
  room: { id: string; name: string; kind?: AttendanceRoomKind };
  week: number | null;
  weekStale: boolean;
  participants: WorkshopParticipant[];
  visitors: WorkshopVisitor[];
  /** Active rooms for the move picker: specialists first, then workshops, each by Polish name. */
  rooms: PickerRoom[];
}

/** A move or return as the API reports it; `roomId` null means back to the plan. */
export interface ParticipantMove {
  roomId: string | null;
  movedAt: string;
}

/** Where a participant is now. `moved` is true when the newest move today put them in `roomId`. */
export interface ParticipantLocation {
  roomId: string | null;
  roomName: string | null;
  roomKind: RoomKind | null;
  moved: boolean;
  movedAt: string | null;
}

export interface LocationEntry {
  id: string;
  firstName: string;
  lastName: string;
  groupName: string | null;
  status: AttendanceStatus | null;
  /** The type of today's absence, as on AttendanceMark. */
  absenceReason?: AbsenceReason | null;
  location: ParticipantLocation;
  /** Their own workshop this week (where "Wrócił" puts them back); null when the plan gives none. */
  home: PickerRoom | null;
}

/** The all-participants overview: everyone active and where they are now. */
export interface LiveLocations {
  /** When the server read it (ISO), as in WorkshopAttendance. */
  asOf: string;
  week: number | null;
  weekStale: boolean;
  rooms: PickerRoom[];
  participants: LocationEntry[];
}

/** Handed from a page to a live island so it can open a Realtime socket. */
export interface RealtimeConfig {
  url: string;
  key: string;
}

/** One participant's attended and absent days in a month (the monthly attendance report). */
export interface MonthlyTotal {
  participantId: string;
  firstName: string;
  lastName: string;
  presentDays: number;
  /** Every absent day, with or without a type. */
  absentDays: number;
  /** Absent days by type; days recorded without a type are only in `absentDays`. */
  absentByReason: Record<AbsenceReason, number>;
}

/** A group's participants in the monthly report; `groupName` is null for those without a group. */
export interface MonthlyTotalsGroup {
  groupId: string | null;
  groupName: string | null;
  participants: MonthlyTotal[];
}

/** One participant on the admin's correction screen for a past day (attendance_day()). */
export interface CorrectionRow {
  id: string;
  firstName: string;
  lastName: string;
  /** Archived since: listed only when marked that day, and never editable. */
  archived: boolean;
  /** The workshop the mark is (or would be) stored in that day; null when the group has none. */
  workshop: { id: string; name: string } | null;
  mark: AttendanceMark | null;
  /** Who made the mark ("Imię Nazwisko"); null without a mark or for an account without a name. */
  markedBy: string | null;
}

export interface CorrectionGroup {
  groupId: string | null;
  groupName: string | null;
  participants: CorrectionRow[];
}

/** A day on the correction screen. `editable` follows the correction window (current and previous month). */
export interface CorrectionDay {
  day: string;
  editable: boolean;
  groups: CorrectionGroup[];
}

/** A weekday on the Frekwencja month grid (attendance_month_days()). */
export interface MonthDay {
  day: string;
  present: number;
  absent: number;
  /** Active participants who could be marked that day but are not. */
  unmarked: number;
  editable: boolean;
}

/** Mirrors activity_hours.scope: one room, every workshop at once, or the whole facility. */
export type ActivityScope = "room" | "workshops" | "facility";

/** One slot of the activity hours ("Godziny zajęć"): a weekday's start and end for a room, all workshops or the facility. */
export interface ActivitySlot {
  id: string;
  /** ISO weekday: 1 = Monday … 5 = Friday. */
  weekday: number;
  /** Warsaw wall-clock time, "HH:MM". */
  startsAt: string;
  endsAt: string;
  scope: ActivityScope;
  /** Set for a room slot; `archived` rooms are left out of the daily views. */
  room: { id: string; name: string; kind: RoomKind; archived: boolean } | null;
  title: string | null;
}
