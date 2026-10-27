// Calendar dates travel as "YYYY-MM-DD" strings. Format them at UTC midnight so no
// time zone can shift the day.
const formatter = new Intl.DateTimeFormat("pl-PL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-11-20" → "20.11.2026". */
export function formatDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return formatter.format(new Date(Date.UTC(year, month - 1, day)));
}

const longDay = new Intl.DateTimeFormat("pl-PL", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/Warsaw",
});

/**
 * "piątek, 23 października" or "piątek 23 października" → "Piątek, 23 października". Newer ICU
 * data already puts the comma after the weekday, older data doesn't: add it only when missing.
 */
export function capitalizeLongDay(text: string) {
  const withComma = text.replace(/^(\p{L}+),?\s+/u, "$1, ");
  return withComma.charAt(0).toLocaleUpperCase("pl") + withComma.slice(1);
}

/** An instant as the facility's long day, e.g. "Piątek, 23 października". */
export function formatLongDay(instant = new Date()) {
  return capitalizeLongDay(longDay.format(instant));
}
