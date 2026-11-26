import { describe, expect, it } from "vitest";
import {
  correctionWindowStart,
  isCorrectable,
  isWeekday,
  monthWeeks,
  nextWeekday,
  parseDay,
  previousWeekday,
} from "@/lib/attendance-correction";

// Thursday.
const today = "2026-11-26";

describe("correction window", () => {
  it("starts on the 1st of the previous month, also across a year boundary", () => {
    expect(correctionWindowStart(today)).toBe("2026-10-01");
    expect(correctionWindowStart("2027-01-05")).toBe("2026-12-01");
    expect(correctionWindowStart("2026-03-31")).toBe("2026-02-01");
  });

  it("covers weekdays from the window start to today, as admin_set_attendance()", () => {
    expect(isCorrectable("2026-10-01", today)).toBe(true);
    expect(isCorrectable("2026-09-30", today)).toBe(false);
    expect(isCorrectable(today, today)).toBe(true);
    expect(isCorrectable("2026-11-27", today)).toBe(false);
  });

  it("leaves out weekends", () => {
    expect(isWeekday("2026-11-21")).toBe(false);
    expect(isWeekday("2026-11-22")).toBe(false);
    expect(isCorrectable("2026-11-21", today)).toBe(false);
    expect(isCorrectable("2026-11-23", today)).toBe(true);
  });
});

describe("weekday navigation", () => {
  it("goes back from a Monday to the Friday before", () => {
    expect(previousWeekday("2026-11-23")).toBe("2026-11-20");
    expect(previousWeekday("2026-11-26")).toBe("2026-11-25");
  });

  it("goes forward over a weekend and stops at today", () => {
    expect(nextWeekday("2026-11-20", today)).toBe("2026-11-23");
    expect(nextWeekday("2026-11-25", today)).toBe(today);
    expect(nextWeekday(today, today)).toBeNull();
  });
});

describe("monthWeeks", () => {
  it("pads a month starting on a Wednesday and ends at the month's last weekday", () => {
    // July 2026: Wednesday 1st, Friday 31st.
    const weeks = monthWeeks("2026-07", "2026-08-15");
    expect(weeks[0]).toEqual([null, null, "2026-07-01", "2026-07-02", "2026-07-03"]);
    expect(weeks.at(-1)).toEqual(["2026-07-27", "2026-07-28", "2026-07-29", "2026-07-30", "2026-07-31"]);
    expect(weeks).toHaveLength(5);
  });

  it("drops a first row with no weekday of the month (a month starting on a Saturday)", () => {
    // August 2026: Saturday 1st.
    const weeks = monthWeeks("2026-08", "2026-09-15");
    expect(weeks[0]).toEqual(["2026-08-03", "2026-08-04", "2026-08-05", "2026-08-06", "2026-08-07"]);
    expect(weeks.at(-1)).toEqual(["2026-08-31", null, null, null, null]);
  });

  it("stops at today in the current month", () => {
    const weeks = monthWeeks("2026-11", today);
    expect(weeks.at(-1)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", today, null]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(19);
  });
});

describe("parseDay", () => {
  it("keeps a valid past weekday and today", () => {
    expect(parseDay("2026-11-20", today)).toBe("2026-11-20");
    expect(parseDay(today, today)).toBe(today);
    expect(parseDay("2025-03-03", today)).toBe("2025-03-03");
  });

  it("rejects malformed, impossible, future, weekend and too-early days", () => {
    for (const value of [
      undefined,
      null,
      "",
      "2026-11-2",
      "26-11-2026",
      "2026-02-30",
      "2026-11-27",
      "2026-11-21",
      "2023-12-29",
    ]) {
      expect(parseDay(value, today)).toBeNull();
    }
  });
});
