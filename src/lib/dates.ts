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

/**
 * A date typed by hand as "YYYY-MM-DD", or null when it is not a real date. Day first, the Polish
 * way: "15.03.2028", "15.3.2028", "15-03-2028", "15/03/2028", "15 03 2028", "15032028"; a two-digit
 * year is 20xx ("15.03.28"). A pasted ISO date ("2028-03-15") works too.
 */
export function parseDateInput(text: string): string | null {
  const input = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);
  const parts = iso
    ? [iso[3], iso[2], iso[1]]
    : (/^(\d{1,2})[.\-/, ]+(\d{1,2})[.\-/, ]+(\d{4}|\d{2})\.?$/.exec(input)?.slice(1) ??
      /^(\d{2})(\d{2})(\d{4})$/.exec(input)?.slice(1));
  if (!parts) return null;
  const [day, month] = parts.map(Number);
  const year = parts[2].length === 2 ? 2000 + Number(parts[2]) : Number(parts[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Date.UTC rolls 31.02 over into March: a real date comes back unchanged.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Puts in the dots while a date is typed digit by digit ("15" → "15.", "15.03" → "15.03."), so the
 * numeric keypad is enough on a phone. Only when the text grew: deleting a dot leaves it deleted.
 * A separator typed right after such a dot is dropped ("15." + "." stays "15.").
 */
export function autoDotDateInput(previous: string, next: string) {
  if (next.length <= previous.length) return next;
  if (previous.endsWith(".") && /^[.\-/, ]$/.test(next.slice(previous.length)) && next.startsWith(previous)) {
    return previous;
  }
  return /^\d{2}$|^\d{1,2}\.\d{2}$/.test(next) ? `${next}.` : next;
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
