import { describe, expect, it } from "vitest";
import { buildDigest, daysUntil, reminderLabel, runIsStale, sortReminders } from "@/lib/reminders";

const TODAY = "2026-10-25";

describe("daysUntil", () => {
  it("counts whole days, across month ends and negative once past", () => {
    expect(daysUntil("2026-11-20", TODAY)).toBe(26);
    expect(daysUntil("2026-10-25", TODAY)).toBe(0);
    expect(daysUntil("2026-10-22", TODAY)).toBe(-3);
    expect(daysUntil("2027-03-01", "2027-02-28")).toBe(1);
  });
});

describe("reminderLabel", () => {
  it("says how long a decision still has, with Polish plurals", () => {
    expect(reminderLabel("decision", "2026-10-26", TODAY)).toBe("Decyzja wygasa 26.10.2026 (za 1 dzień)");
    expect(reminderLabel("decision", "2026-10-27", TODAY)).toBe("Decyzja wygasa 27.10.2026 (za 2 dni)");
    expect(reminderLabel("decision", "2026-11-15", TODAY)).toBe("Decyzja wygasa 15.11.2026 (za 21 dni)");
  });

  it("words today and expired dates", () => {
    expect(reminderLabel("decision", TODAY, TODAY)).toBe("Decyzja wygasa dziś (25.10.2026)");
    expect(reminderLabel("decision", "2026-10-22", TODAY)).toBe("Decyzja wygasła 22.10.2026 (3 dni temu)");
    expect(reminderLabel("plan_evaluation", "2026-10-24", TODAY)).toBe("Ocena planu minęła 24.10.2026 (1 dzień temu)");
    expect(reminderLabel("plan_evaluation", "2026-11-01", TODAY)).toBe("Ocena planu do 01.11.2026 (za 7 dni)");
  });
});

describe("sortReminders", () => {
  it("puts what has passed first, then by surname", () => {
    const sorted = sortReminders([
      { firstName: "Ewa", lastName: "Żak", kind: "decision" as const, dueDate: "2026-11-01" },
      { firstName: "Jan", lastName: "Nowak", kind: "decision" as const, dueDate: "2026-11-01" },
      { firstName: "Ola", lastName: "Kot", kind: "plan_evaluation" as const, dueDate: "2026-10-20" },
    ]);
    expect(sorted.map((line) => line.lastName)).toEqual(["Kot", "Nowak", "Żak"]);
  });
});

describe("buildDigest", () => {
  const line = (lastName: string, dueDate: string) => ({
    firstName: "Anna",
    lastName,
    kind: "decision" as const,
    dueDate,
  });

  it("counts in the subject with the right plural", () => {
    expect(buildDigest([line("A", "2026-11-01")], TODAY).subject).toBe("ŚDS: 1 przypomnienie o terminach");
    expect(buildDigest([line("A", "2026-11-01"), line("B", "2026-11-01")], TODAY).subject).toBe(
      "ŚDS: 2 przypomnienia o terminach",
    );
    expect(
      buildDigest(
        Array.from({ length: 5 }, () => line("A", "2026-11-01")),
        TODAY,
      ).subject,
    ).toBe("ŚDS: 5 przypomnień o terminach");
  });

  it("lists one line per reminder, expired first", () => {
    const { text } = buildDigest([line("Nowak", "2026-11-15"), line("Kot", "2026-10-20")], TODAY);
    const lines = text.split("\n").filter((l) => l.startsWith("- "));
    expect(lines).toEqual([
      "- Anna Kot: Decyzja wygasła 20.10.2026 (5 dni temu)",
      "- Anna Nowak: Decyzja wygasa 15.11.2026 (za 21 dni)",
    ]);
  });

  it("holds a long digest without trimming", () => {
    const many = Array.from({ length: 60 }, (_, i) => line(`N${String(i).padStart(2, "0")}`, "2026-11-01"));
    expect(
      buildDigest(many, TODAY)
        .text.split("\n")
        .filter((l) => l.startsWith("- ")),
    ).toHaveLength(60);
  });
});

describe("runIsStale", () => {
  const now = new Date("2026-10-25T12:00:00Z");
  it("is stale after 36 hours and when there has been no run", () => {
    expect(runIsStale(null, now)).toBe(true);
    expect(runIsStale("2026-10-23T23:00:00Z", now)).toBe(true);
    expect(runIsStale("2026-10-24T06:00:00Z", now)).toBe(false);
    expect(runIsStale("2026-10-25T06:00:00Z", now)).toBe(false);
  });
});
