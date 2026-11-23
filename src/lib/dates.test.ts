import { describe, expect, it } from "vitest";
import { autoDotDateInput, capitalizeLongDay, formatDate, parseDateInput } from "@/lib/dates";

describe("parseDateInput", () => {
  it("reads a day-first date with any common separator", () => {
    for (const text of ["15.03.2028", "15.3.2028", "15-03-2028", "15/03/2028", "15 03 2028", " 15.03.2028. "]) {
      expect(parseDateInput(text)).toBe("2028-03-15");
    }
  });

  it("reads eight digits typed without separators", () => {
    expect(parseDateInput("15032028")).toBe("2028-03-15");
  });

  it("takes a two-digit year as 20xx", () => {
    expect(parseDateInput("1.3.29")).toBe("2029-03-01");
  });

  it("reads a pasted ISO date", () => {
    expect(parseDateInput("2028-03-15")).toBe("2028-03-15");
  });

  it("refuses dates that do not exist", () => {
    expect(parseDateInput("31.02.2028")).toBeNull();
    expect(parseDateInput("29.02.2027")).toBeNull();
    expect(parseDateInput("00.01.2028")).toBeNull();
    expect(parseDateInput("12.13.2028")).toBeNull();
    expect(parseDateInput("2028-02-30")).toBeNull();
  });

  it("accepts 29 February in a leap year", () => {
    expect(parseDateInput("29.02.2028")).toBe("2028-02-29");
  });

  it("refuses unfinished or garbled text", () => {
    for (const text of ["", "15", "15.03", "15.03.", "15.03.202", "jutro", "15.03.2028 10:00", "1503202"]) {
      expect(parseDateInput(text)).toBeNull();
    }
  });

  it("round-trips with formatDate", () => {
    expect(parseDateInput(formatDate("2031-12-01"))).toBe("2031-12-01");
  });
});

describe("autoDotDateInput", () => {
  it("adds the dots while digits are typed", () => {
    expect(autoDotDateInput("1", "15")).toBe("15.");
    expect(autoDotDateInput("15.0", "15.03")).toBe("15.03.");
    expect(autoDotDateInput("1.0", "1.03")).toBe("1.03.");
    expect(autoDotDateInput("15.03.202", "15.03.2028")).toBe("15.03.2028");
  });

  it("drops a separator typed right after an added dot", () => {
    expect(autoDotDateInput("15.", "15..")).toBe("15.");
    expect(autoDotDateInput("15.03.", "15.03.-")).toBe("15.03.");
    expect(autoDotDateInput("1", "1.")).toBe("1.");
  });

  it("leaves a deleted dot deleted", () => {
    expect(autoDotDateInput("15.", "15")).toBe("15");
    expect(autoDotDateInput("15.03.", "15.03")).toBe("15.03");
  });
});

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
