import { FIRST_MONTH } from "@/lib/attendance-months";

// The admin's late attendance correction. Days travel as "YYYY-MM-DD" on the Warsaw calendar
// (callers pass today from facilityToday()). The database is the gate: admin_set_attendance()
// accepts weekdays from the 1st of the previous month up to today. These helpers only decide what
// the screens offer, by the same rule.

const daySchema = /^(\d{4})-(\d{2})-(\d{2})$/;

function toDate(day: string) {
  return new Date(`${day}T00:00:00Z`);
}

function toDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(day: string, delta: number) {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + delta);
  return toDay(date);
}

/** 1 = Monday … 7 = Sunday, as isodow. */
function isoWeekday(day: string) {
  return toDate(day).getUTCDay() || 7;
}

export function isWeekday(day: string) {
  return isoWeekday(day) < 6;
}

/** The first day the admin may correct: the 1st of the previous month. */
export function correctionWindowStart(today: string) {
  const [year, month] = today.split("-").map(Number);
  return toDay(new Date(Date.UTC(year, month - 2, 1)));
}

/** True when the admin may correct the day: a weekday from the window start to today. */
export function isCorrectable(day: string, today: string) {
  return isWeekday(day) && day >= correctionWindowStart(today) && day <= today;
}

/** The weekday before (Friday before a Monday). */
export function previousWeekday(day: string) {
  let previous = addDays(day, -1);
  while (!isWeekday(previous)) previous = addDays(previous, -1);
  return previous;
}

/** The weekday after, or null when it would be after today. */
export function nextWeekday(day: string, today: string) {
  let next = addDays(day, 1);
  while (!isWeekday(next)) next = addDays(next, 1);
  return next > today ? null : next;
}

/**
 * The month ("YYYY-MM") as Monday–Friday rows. Days before the 1st, after the month's end and
 * after today are null; rows with no day left are dropped.
 */
export function monthWeeks(month: string, today: string): (string | null)[][] {
  const first = `${month}-01`;
  const [year, number] = month.split("-").map(Number);
  const last = toDay(new Date(Date.UTC(year, number, 0)));
  const weeks: (string | null)[][] = [];
  let monday = addDays(first, 1 - isoWeekday(first));
  while (monday <= last) {
    const row = [0, 1, 2, 3, 4].map((offset) => {
      const day = addDays(monday, offset);
      return day >= first && day <= last && day <= today ? day : null;
    });
    if (row.some((day) => day !== null)) weeks.push(row);
    monday = addDays(monday, 7);
  }
  return weeks;
}

/** A valid weekday from FIRST_MONTH up to today, or null. */
export function parseDay(value: string | null | undefined, today: string) {
  const match = value ? daySchema.exec(value) : null;
  if (!match || !value) return null;
  const date = toDate(value);
  if (Number.isNaN(date.getTime()) || toDay(date) !== value) return null;
  if (!isWeekday(value) || value > today || value < `${FIRST_MONTH}-01`) return null;
  return value;
}
