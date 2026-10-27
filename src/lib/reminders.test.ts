import { describe, expect, it } from "vitest";
import {
  buildDigest,
  daysUntil,
  dueDeadlines,
  monthBefore,
  reminderLabel,
  runIsStale,
  sortReminders,
} from "@/lib/reminders";
import type { Participant } from "@/types";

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

describe("monthBefore", () => {
  it("goes back one calendar month, clamped to the shorter month like Postgres", () => {
    expect(monthBefore("2026-11-20")).toBe("2026-10-20");
    expect(monthBefore("2026-03-31")).toBe("2026-02-28");
    expect(monthBefore("2028-03-31")).toBe("2028-02-29");
    expect(monthBefore("2027-01-15")).toBe("2026-12-15");
  });
});

describe("dueDeadlines", () => {
  function participant(id: string, decisionEnd: string | null, planEvaluationDue: string | null, archived = false) {
    return {
      id,
      firstName: "Jan",
      lastName: id,
      groupId: null,
      groupName: null,
      archivedAt: archived ? "2026-10-01T00:00:00Z" : null,
      deadlines: { decisionKind: null, decisionStart: null, decisionEnd, planEvaluationDue },
    } satisfies Participant;
  }

  it("lists dates from a month before and every date already past, earliest first", () => {
    const due = dueDeadlines(
      [
        participant("A", "2026-11-25", "2026-11-26"), // a month ahead: the decision yes, the plan not yet
        participant("B", "2026-10-24", "2026-10-24"), // both already past
        participant("C", "2027-05-01", null),
      ],
      TODAY,
    );
    expect(due.map((d) => [d.lastName, d.kind, d.dueDate])).toEqual([
      ["B", "decision", "2026-10-24"],
      ["B", "plan_evaluation", "2026-10-24"],
      ["A", "decision", "2026-11-25"],
    ]);
  });

  it("skips archived participants and those without dates", () => {
    const none = { ...participant("D", null, null), deadlines: null };
    expect(dueDeadlines([participant("E", "2026-10-20", null, true), none], TODAY)).toEqual([]);
  });
});
