import { z } from "zod";

// Months of the attendance totals report travel as "YYYY-MM" (the page's ?month=). The facility
// runs on Warsaw time, so callers pass today's Warsaw date ("YYYY-MM-DD", see facilityToday).

/** The earliest month the report offers: before the app existed there is nothing to show. */
export const FIRST_MONTH = "2024-01";

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const label = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric", timeZone: "UTC" });

/** The Warsaw month of a date, as "YYYY-MM". */
export function currentMonth(today: string) {
  return today.slice(0, 7);
}

/** The requested month, or the current one when missing, malformed, in the future or before FIRST_MONTH. */
export function parseMonth(value: string | null | undefined, today: string) {
  const current = currentMonth(today);
  const parsed = monthSchema.safeParse(value);
  if (!parsed.success || parsed.data > current || parsed.data < FIRST_MONTH) return current;
  return parsed.data;
}

function shift(month: string, delta: number) {
  const [year, number] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

/** The month before, or null at FIRST_MONTH. */
export function previousMonth(month: string) {
  const previous = shift(month, -1);
  return previous < FIRST_MONTH ? null : previous;
}

/** The month after, or null when it would be in the future. */
export function nextMonth(month: string, today: string) {
  const next = shift(month, 1);
  return next > currentMonth(today) ? null : next;
}

/** "2026-10" → "październik 2026". */
export function monthLabel(month: string) {
  const [year, number] = month.split("-").map(Number);
  return label.format(new Date(Date.UTC(year, number - 1, 1)));
}

/** The first day of the month, as the database function takes it. */
export function monthStart(month: string) {
  return `${month}-01`;
}
