import { formatDate } from "@/lib/dates";
import { plural } from "@/lib/plural";
import type { CalendarEvent } from "@/types";

// Texts and grouping for the calendar (S-08). The admin list, the agenda and the email all read
// from here, so they say the same thing.

const shortWeekday = new Intl.DateTimeFormat("pl-PL", { weekday: "short", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function utc(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** "2026-10-30" shifted by a number of days. */
export function addDays(isoDate: string, days: number) {
  const date = utc(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** "pt., 30.10.2026, 09:00–14:00"; the time part is left out when the event has none. */
export function eventWhen(event: Pick<CalendarEvent, "startsOn" | "startsAt" | "endsAt">) {
  const day = `${shortWeekday.format(utc(event.startsOn))}, ${formatDate(event.startsOn)}`;
  if (!event.startsAt) return day;
  return event.endsAt ? `${day}, ${event.startsAt}–${event.endsAt}` : `${day}, od ${event.startsAt}`;
}

/** "Piątek, 30 października" for the agenda's day headings. */
export function dayHeading(isoDate: string) {
  const text = longDay.format(utc(isoDate));
  return text.charAt(0).toLocaleUpperCase("pl") + text.slice(1).replace(" ", ", ");
}

/** The email for an announced event: a new one, or one whose date or time changed. */
export function buildAnnouncement(event: CalendarEvent, kind: "new" | "changed") {
  const subject = kind === "new" ? `ŚDS: nowe wydarzenie — ${event.title}` : `ŚDS: zmieniono termin — ${event.title}`;
  const lines = [
    "Dzień dobry,",
    "",
    kind === "new" ? "w kalendarzu pojawiło się nowe wydarzenie:" : "zmienił się termin wydarzenia w kalendarzu:",
    "",
    event.title,
    eventWhen(event),
  ];
  if (event.note) lines.push("", event.note);
  lines.push("", "Zobaczysz je w aplikacji w zakładce Kalendarz.");
  return { subject, text: lines.join("\n") };
}

/** What the admin is told after a save that announced the event. */
export function announcementNotice(sent: number, failed: number) {
  if (failed === 0) {
    return sent === 0
      ? "Nie ma komu wysłać e-maila."
      : `Wysłano e-mail do ${sent} ${plural(sent, "osoby", "osób", "osób")}.`;
  }
  return `E-mail nie dotarł do ${failed} z ${sent + failed} osób. Użyj „Wyślij ponownie”.`;
}

export interface DayGroup {
  date: string;
  isToday: boolean;
  events: CalendarEvent[];
}

/** Events grouped by day, earliest first; within a day, all-day events first and then by start time. */
export function groupByDay(events: CalendarEvent[], today: string): DayGroup[] {
  const sorted = [...events].sort(
    (a, b) =>
      a.startsOn.localeCompare(b.startsOn) ||
      (a.startsAt ?? "").localeCompare(b.startsAt ?? "") ||
      a.title.localeCompare(b.title, "pl"),
  );
  const groups: DayGroup[] = [];
  for (const event of sorted) {
    const last = groups.at(-1);
    if (last?.date === event.startsOn) last.events.push(event);
    else groups.push({ date: event.startsOn, isToday: event.startsOn === today, events: [event] });
  }
  return groups;
}
