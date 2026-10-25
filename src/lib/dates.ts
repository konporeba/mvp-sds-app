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

/** An instant as the facility's long day, e.g. "Piątek, 23 października". */
export function formatLongDay(instant = new Date()) {
  const text = longDay.format(instant);
  return text.charAt(0).toLocaleUpperCase("pl") + text.slice(1).replace(" ", ", ");
}
