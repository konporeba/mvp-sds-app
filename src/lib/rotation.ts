import type { Participant, ParticipantGroup, Rotation, RotationCell, RotationWorkshop } from "@/types";

// Pure helpers for the weekly workshop rotation. The facility runs on Warsaw time while the
// Worker runs on UTC, so "this week" is always worked out on the Warsaw calendar.

const TIME_ZONE = "Europe/Warsaw";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

const calendarParts = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const shortDate = new Intl.DateTimeFormat("pl-PL", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" });

/** 3 → "III". Weeks run 1–12. */
export function romanWeek(week: number) {
  return ROMAN[week - 1] ?? String(week);
}

/** The Warsaw calendar date of an instant, as "YYYY-MM-DD". */
function warsawDate(instant: Date) {
  const part = (type: string) => calendarParts.formatToParts(instant).find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The facility's calendar date today ("YYYY-MM-DD"); the same rule as public.facility_today(). */
export function facilityToday(now = new Date()) {
  return warsawDate(now);
}

/**
 * True when there is no week today (the admin has not set one yet, or removed today's week):
 * nobody knows which workshop a group is in. The week itself moves on every Monday by itself.
 */
export function isWeekStale(rotation: Pick<Rotation, "currentWeek">) {
  return rotation.currentWeek === null;
}

/** The week after `week` in the cycle (after the last week comes week 1). */
export function nextWeek(weeks: number[], week: number) {
  const index = weeks.indexOf(week);
  return weeks[(index + 1) % weeks.length] ?? week;
}

/** The Monday after a "YYYY-MM-DD" date, as "02.11": when the next week starts. */
export function nextMonday(today: string) {
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + 7 - ((date.getUTCDay() + 6) % 7));
  return shortDate.format(new Date(date.getTime() + 12 * 3_600_000));
}

/** The workshop a group has in a week, or null when it has none. */
export function workshopFor(rotation: Rotation, groupId: string, week: number): RotationWorkshop | null {
  const cell = rotation.cells.find((c) => c.week === week && c.groupId === groupId);
  return (cell && rotation.workshops.find((w) => w.roomId === cell.roomId)) ?? null;
}

/** Groups with no workshop in a week (shown as a warning under the grid). */
export function groupsWithoutWorkshop(rotation: Rotation, groups: ParticipantGroup[], week: number) {
  return groups.filter((group) => !rotation.cells.some((c) => c.week === week && c.groupId === group.id));
}

/** Participants who are in no workshop in a week: no group, or a group with no cell. */
export function participantsWithoutWorkshop(rotation: Rotation, participants: Participant[], week: number) {
  return participants.filter((p) => !p.groupId || !workshopFor(rotation, p.groupId, week));
}

/** The first group placed twice in one week, or null. */
export function duplicateInWeek(cells: RotationCell[]): { week: number; groupId: string } | null {
  const seen = new Set<string>();
  for (const cell of cells) {
    const key = `${cell.week}:${cell.groupId}`;
    if (seen.has(key)) return { week: cell.week, groupId: cell.groupId };
    seen.add(key);
  }
  return null;
}
