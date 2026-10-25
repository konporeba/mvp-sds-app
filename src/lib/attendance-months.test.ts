import { describe, expect, it } from "vitest";
import { currentMonth, monthLabel, monthStart, nextMonth, parseMonth, previousMonth } from "@/lib/attendance-months";

const today = "2026-10-25";

describe("parseMonth", () => {
  it("keeps a valid past or current month", () => {
    expect(parseMonth("2026-03", today)).toBe("2026-03");
    expect(parseMonth("2026-10", today)).toBe("2026-10");
  });

  it("falls back to the current month for missing or malformed values", () => {
    for (const value of [undefined, null, "", "2026-3", "2026-13", "2026-00", "10-2026", "abc", "2026-10-01"]) {
      expect(parseMonth(value, today)).toBe("2026-10");
    }
  });

  it("falls back for a future month and for one before the first", () => {
    expect(parseMonth("2026-11", today)).toBe("2026-10");
    expect(parseMonth("2023-12", today)).toBe("2026-10");
  });
});

describe("navigation", () => {
  it("steps across a year boundary", () => {
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(nextMonth("2025-12", today)).toBe("2026-01");
  });

  it("has no next month in the current month and no previous before the first", () => {
    expect(nextMonth("2026-10", today)).toBeNull();
    expect(previousMonth("2024-01")).toBeNull();
  });
});

describe("helpers", () => {
  it("names the Warsaw month, which changes at Warsaw midnight, not UTC", () => {
    // 2026-10-31 23:30 Warsaw is still October; facilityToday gives the Warsaw date, so it is passed in.
    expect(currentMonth("2026-10-31")).toBe("2026-10");
    expect(currentMonth("2026-11-01")).toBe("2026-11");
  });

  it("labels a month in Polish and gives its first day", () => {
    expect(monthLabel("2026-10")).toBe("październik 2026");
    expect(monthStart("2026-02")).toBe("2026-02-01");
  });
});
