import { capitalizeLongDay, formatDate } from "@/lib/dates";
import { button, detailsCard, paragraph, renderEmail } from "@/lib/email-template";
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

const WEEKDAY_SHORT = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "So"];
const MONTH_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];

/** "2026-10-30" → { weekday: "Pt", day: 30, month: "paź" } for the agenda's date blocks. */
export function dateParts(isoDate: string) {
  const date = utc(isoDate);
  return { weekday: WEEKDAY_SHORT[date.getUTCDay()], day: date.getUTCDate(), month: MONTH_SHORT[date.getUTCMonth()] };
}

/** Whole days from one date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string) {
  return Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
}

/** Monday to Sunday of the week that holds the date. */
export function weekOf(isoDate: string) {
  const monday = addDays(isoDate, -((utc(isoDate).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The week the calendar shows: this one on weekdays, the coming one on Saturday and Sunday, when
 * the facility is closed and the rest of this week is already over.
 */
export function shownWeek(today: string) {
  const weekend = [0, 6].includes(utc(today).getUTCDay());
  return {
    days: weekOf(weekend ? addDays(today, 2) : today),
    label: weekend ? "W przyszłym tygodniu" : "W tym tygodniu",
  };
}

/** How far a day is from today: "dziś", "jutro", "za 5 dni", "wczoraj", "3 dni temu". */
export function relativeDay(isoDate: string, today: string) {
  const days = daysBetween(today, isoDate);
  if (days === 0) return "dziś";
  if (days === 1) return "jutro";
  if (days === -1) return "wczoraj";
  return days > 0 ? `za ${days} dni` : `${-days} dni temu`;
}

/** "09:00–14:00", "od 09:00" or "Cały dzień". */
export function eventTime(event: Pick<CalendarEvent, "startsAt" | "endsAt">) {
  if (!event.startsAt) return "Cały dzień";
  return event.endsAt ? `${event.startsAt}–${event.endsAt}` : `od ${event.startsAt}`;
}

/** "pt., 30.10.2026, 09:00–14:00"; the time part is left out when the event has none. */
export function eventWhen(event: Pick<CalendarEvent, "startsOn" | "startsAt" | "endsAt">) {
  const day = `${shortWeekday.format(utc(event.startsOn))}, ${formatDate(event.startsOn)}`;
  if (!event.startsAt) return day;
  return event.endsAt ? `${day}, ${event.startsAt}–${event.endsAt}` : `${day}, od ${event.startsAt}`;
}

/** "Piątek, 30 października" for the agenda's day headings. */
export function dayHeading(isoDate: string) {
  return capitalizeLongDay(longDay.format(utc(isoDate)));
}

/** The email for an announced event: a new one, or one whose date or time changed. `appUrl` adds a button to the calendar. */
export function buildAnnouncement(event: CalendarEvent, kind: "new" | "changed", appUrl?: string) {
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

  const intro =
    kind === "new" ? "W kalendarzu pojawiło się nowe wydarzenie:" : "Zmienił się termin wydarzenia w kalendarzu:";
  const rows = [
    { label: "Wydarzenie", value: event.title },
    { label: "Kiedy", value: eventWhen(event) },
  ];
  if (event.note) rows.push({ label: "Notatka", value: event.note });
  const html = renderEmail({
    tone: "calendar",
    title: kind === "new" ? "🎉 Nowe wydarzenie" : "🔄 Zmieniono termin",
    preheader: `${event.title} — ${eventWhen(event)}`,
    content: [
      paragraph("Dzień dobry,"),
      paragraph(intro),
      detailsCard(rows, "calendar"),
      appUrl ? button("Otwórz kalendarz", new URL("/calendar", appUrl).toString(), "calendar") : "",
      paragraph("Wydarzenie zobaczysz w aplikacji w zakładce <strong>Kalendarz</strong>."),
    ].join("\n"),
  });
  return { subject, text: lines.join("\n"), html };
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

export interface AgendaSection {
  label: string;
  groups: DayGroup[];
}

/** Upcoming days (earliest first, from groupByDay) under Dziś / Jutro / the shown week / Później. */
export function agendaSections(groups: DayGroup[], today: string): AgendaSection[] {
  const week = shownWeek(today);
  const sunday = week.days[6];
  const sections: AgendaSection[] = [];
  for (const group of groups) {
    const days = daysBetween(today, group.date);
    const label = days <= 0 ? "Dziś" : days === 1 ? "Jutro" : group.date <= sunday ? week.label : "Później";
    const last = sections.at(-1);
    if (last?.label === label) last.groups.push(group);
    else sections.push({ label, groups: [group] });
  }
  return sections;
}

const monthTitle = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric", timeZone: "UTC" });

/** "2026-10" → "Październik 2026" for the month grid's heading. */
export function monthHeading(month: string) {
  const text = monthTitle.format(utc(`${month}-01`));
  return text.charAt(0).toLocaleUpperCase("pl") + text.slice(1);
}

/** "2026-10" shifted by a number of months. */
export function addMonths(month: string, months: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + months, 1)).toISOString().slice(0, 7);
}

/** The month grid: whole weeks, Monday to Sunday, from the week of the 1st to the week of the last day. */
export function monthWeeks(month: string) {
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[][] = [];
  for (let monday = weekOf(`${month}-01`)[0]; monday <= last; monday = addDays(monday, 7)) {
    weeks.push(weekOf(monday));
  }
  return weeks;
}
