import { describe, expect, it } from "vitest";
import { capitalizeLongDay, formatDate } from "@/lib/dates";

describe("formatDate", () => {
  it("formats an ISO date the Polish way", () => {
    expect(formatDate("2026-11-20")).toBe("20.11.2026");
  });
});

describe("capitalizeLongDay", () => {
  it("puts exactly one comma after the weekday, whatever the ICU data gave", () => {
    expect(capitalizeLongDay("piątek, 23 października")).toBe("Piątek, 23 października");
    expect(capitalizeLongDay("piątek 23 października")).toBe("Piątek, 23 października");
    expect(capitalizeLongDay("środa, 4 listopada")).toBe("Środa, 4 listopada");
  });
});
