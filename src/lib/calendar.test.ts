import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  agendaSections,
  announcementNotice,
  buildAnnouncement,
  dateParts,
  dayHeading,
  eventTime,
  eventWhen,
  groupByDay,
  monthHeading,
  monthWeeks,
  relativeDay,
  shownWeek,
  weekOf,
} from "@/lib/calendar";
import type { CalendarEvent } from "@/types";

const event = (patch: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1",
  title: "Wycieczka",
  startsOn: "2026-10-30",
  startsAt: null,
  endsAt: null,
  note: null,
  announcedAt: null,
  announcedBy: null,
  announceKind: null,
  notifiedAt: null,
  emailFailed: 0,
  ...patch,
});

describe("addDays", () => {
  it("crosses month and year ends", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDays("2026-10-25", -30)).toBe("2026-09-25");
  });
});

describe("eventWhen", () => {
  it("shows the day alone, with a start, or with a range", () => {
    expect(eventWhen(event())).toBe("pt., 30.10.2026");
    expect(eventWhen(event({ startsAt: "09:00" }))).toBe("pt., 30.10.2026, od 09:00");
    expect(eventWhen(event({ startsAt: "09:00", endsAt: "14:30" }))).toBe("pt., 30.10.2026, 09:00–14:30");
  });
});

describe("buildAnnouncement", () => {
  it("announces a new event with its time and note", () => {
    const { subject, text } = buildAnnouncement(event({ startsAt: "09:00", endsAt: "14:00", note: "Kanapki" }), "new");
    expect(subject).toBe("ŚDS: nowe wydarzenie — Wycieczka");
    expect(text).toContain("nowe wydarzenie");
    expect(text).toContain("pt., 30.10.2026, 09:00–14:00");
    expect(text).toContain("Kanapki");
  });

  it("says the date changed for a changed event and leaves out an empty note", () => {
    const { subject, text } = buildAnnouncement(event(), "changed");
    expect(subject).toBe("ŚDS: zmieniono termin — Wycieczka");
    expect(text).toContain("zmienił się termin");
    expect(text.split("\n").filter((line) => line === "")).toHaveLength(3);
  });
});

describe("announcementNotice", () => {
  it("counts people with the right plural and reports failures", () => {
    expect(announcementNotice(1, 0)).toBe("Wysłano e-mail do 1 osoby.");
    expect(announcementNotice(5, 0)).toBe("Wysłano e-mail do 5 osób.");
    expect(announcementNotice(0, 0)).toBe("Nie ma komu wysłać e-maila.");
    expect(announcementNotice(3, 2)).toBe("E-mail nie dotarł do 2 z 5 osób. Użyj „Wyślij ponownie”.");
  });
});

describe("groupByDay", () => {
  it("groups by date, all-day first then by start, and marks today", () => {
    const groups = groupByDay(
      [
        event({ id: "a", startsOn: "2026-10-31", startsAt: "10:00", title: "B" }),
        event({ id: "b", startsOn: "2026-10-30", startsAt: "12:00", title: "Późno" }),
        event({ id: "c", startsOn: "2026-10-30", title: "Cały dzień" }),
        event({ id: "d", startsOn: "2026-10-30", startsAt: "08:00", title: "Rano" }),
      ],
      "2026-10-30",
    );
    expect(groups.map((g) => [g.date, g.isToday, g.events.map((e) => e.title)])).toEqual([
      ["2026-10-30", true, ["Cały dzień", "Rano", "Późno"]],
      ["2026-10-31", false, ["B"]],
    ]);
  });
});

describe("agenda helpers", () => {
  it("splits a date into the parts of its date block", () => {
    expect(dateParts("2026-10-30")).toEqual({ weekday: "Pt", day: 30, month: "paź" });
    expect(dateParts("2026-11-01")).toEqual({ weekday: "Nd", day: 1, month: "lis" });
  });

  it("gives a day heading with one comma", () => {
    expect(dayHeading("2026-10-30")).toBe("Piątek, 30 października");
  });

  it("lists Monday to Sunday of the week, also from a Sunday and across a month end", () => {
    expect(weekOf("2026-10-28")).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
    expect(weekOf("2026-11-01")[0]).toBe("2026-10-26");
    expect(weekOf("2026-10-26")[0]).toBe("2026-10-26");
  });

  it("says how far a day is", () => {
    expect(relativeDay("2026-10-28", "2026-10-28")).toBe("dziś");
    expect(relativeDay("2026-10-29", "2026-10-28")).toBe("jutro");
    expect(relativeDay("2026-11-12", "2026-10-28")).toBe("za 15 dni");
    expect(relativeDay("2026-10-27", "2026-10-28")).toBe("wczoraj");
    expect(relativeDay("2026-10-25", "2026-10-28")).toBe("3 dni temu");
  });

  it("shows the time of day or says the event lasts all day", () => {
    expect(eventTime(event())).toBe("Cały dzień");
    expect(eventTime(event({ startsAt: "15:00" }))).toBe("od 15:00");
    expect(eventTime(event({ startsAt: "09:00", endsAt: "14:00" }))).toBe("09:00–14:00");
  });

  it("puts upcoming days under today, tomorrow, this week and later", () => {
    // Wednesday 28 October 2026; the week ends on Sunday 1 November.
    const days = ["2026-10-28", "2026-10-29", "2026-10-30", "2026-11-01", "2026-11-02", "2026-11-12"];
    const groups = groupByDay(
      days.map((startsOn, i) => event({ id: `e${i}`, startsOn })),
      "2026-10-28",
    );
    expect(agendaSections(groups, "2026-10-28").map((s) => [s.label, s.groups.map((g) => g.date)])).toEqual([
      ["Dziś", ["2026-10-28"]],
      ["Jutro", ["2026-10-29"]],
      ["W tym tygodniu", ["2026-10-30", "2026-11-01"]],
      ["Później", ["2026-11-02", "2026-11-12"]],
    ]);
  });

  it("shows the coming week on Saturday and Sunday", () => {
    expect(shownWeek("2026-10-30")).toEqual({ days: weekOf("2026-10-30"), label: "W tym tygodniu" });
    expect(shownWeek("2026-10-31").days[0]).toBe("2026-11-02");
    expect(shownWeek("2026-11-01")).toEqual({ days: weekOf("2026-11-02"), label: "W przyszłym tygodniu" });
    // Sunday 1 November: Monday is tomorrow, the rest of that week comes under the coming week.
    const groups = groupByDay(
      ["2026-11-02", "2026-11-04", "2026-11-09"].map((startsOn, i) => event({ id: `e${i}`, startsOn })),
      "2026-11-01",
    );
    expect(agendaSections(groups, "2026-11-01").map((s) => s.label)).toEqual([
      "Jutro",
      "W przyszłym tygodniu",
      "Później",
    ]);
  });
});

describe("month grid", () => {
  it("names and shifts months across a year end", () => {
    expect(monthHeading("2026-10")).toBe("Październik 2026");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("covers the month in whole Monday-to-Sunday weeks", () => {
    // October 2026 starts on a Thursday and ends on a Saturday.
    const weeks = monthWeeks("2026-10");
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toBe("2026-09-28");
    expect(weeks.at(-1)?.at(-1)).toBe("2026-11-01");
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    // February 2027 starts on a Monday and ends on a Sunday: exactly four weeks.
    expect(monthWeeks("2027-02")).toHaveLength(4);
    expect(monthWeeks("2027-02")[0][0]).toBe("2027-02-01");
  });
});
