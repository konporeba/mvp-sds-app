import { describe, expect, it } from "vitest";
import { facilityToday, isWeekStale, nextMonday, nextWeek, romanWeek } from "@/lib/rotation";

describe("romanWeek", () => {
  it("writes weeks 1–12 in Roman numerals", () => {
    expect(romanWeek(1)).toBe("I");
    expect(romanWeek(4)).toBe("IV");
    expect(romanWeek(12)).toBe("XII");
  });
});

describe("facilityToday", () => {
  it("uses the Warsaw date, not UTC", () => {
    // 23:30 UTC on 25 October 2026 is already 26 October in Warsaw (UTC+1 after the DST change).
    expect(facilityToday(new Date("2026-10-25T23:30:00Z"))).toBe("2026-10-26");
  });
});

describe("the automatic week", () => {
  it("is missing only when no week is set", () => {
    expect(isWeekStale({ currentWeek: null })).toBe(true);
    expect(isWeekStale({ currentWeek: 3 })).toBe(false);
  });

  it("goes on to the next week and wraps after the last", () => {
    expect(nextWeek([1, 2, 3, 4, 5, 6], 2)).toBe(3);
    expect(nextWeek([1, 2, 3, 4, 5, 6], 6)).toBe(1);
  });

  it("changes on the next Monday", () => {
    expect(nextMonday("2026-10-25")).toBe("26.10"); // Sunday
    expect(nextMonday("2026-10-26")).toBe("02.11"); // Monday: the week just started
    expect(nextMonday("2026-10-30")).toBe("02.11"); // Friday
  });
});
