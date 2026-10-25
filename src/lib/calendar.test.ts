import { describe, expect, it } from "vitest";
import { addDays, announcementNotice, buildAnnouncement, eventWhen, groupByDay } from "@/lib/calendar";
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
