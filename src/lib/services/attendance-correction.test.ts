import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PARTICIPANT_ARCHIVED } from "@/lib/services/attendance";
import {
  ADMIN_ONLY,
  ALREADY_MARKED,
  BEFORE_JOINING,
  correctAttendance,
  DAY_OUTSIDE_WINDOW,
  DAY_WEEKEND,
  getCorrectionDay,
  getMonthDays,
  NO_WORKSHOP,
} from "@/lib/services/attendance-correction";
import { SAVE_FAILED } from "@/lib/services/result";

const today = "2026-11-26";

function row(id: string, first: string, last: string, group: string | null, extra: Record<string, unknown> = {}) {
  return {
    participant_id: id,
    first_name: first,
    last_name: last,
    archived: false,
    group_id: group ? `g-${group}` : null,
    group_name: group,
    room_id: group ? "room-a" : null,
    room_name: group ? "Plastyczna" : null,
    status: null,
    absence_reason: null,
    marked_at: null,
    marked_by_first_name: null,
    marked_by_last_name: null,
    ...extra,
  };
}

interface Answer {
  data: unknown;
  error: { code: string; message: string } | null;
}

function fakeSupabase(answer: Answer | ((args: Record<string, unknown>) => Answer)) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const supabase = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve(typeof answer === "function" ? answer(args) : answer);
    },
  } as unknown as SupabaseClient;
  return { supabase, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getCorrectionDay", () => {
  it("asks for the day and groups people like the monthly report", async () => {
    const { supabase, calls } = fakeSupabase({
      data: [
        row("1", "Zofia", "Nowak", null),
        row("2", "Jan", "Kowalski", "II B"),
        row("3", "Ewa", "Zielińska", "I A"),
        row("4", "Anna", "Kowalski", "II B"),
      ],
      error: null,
    });
    const result = await getCorrectionDay(supabase, "2026-11-20", today);
    expect(calls).toEqual([{ name: "attendance_day", args: { p_day: "2026-11-20" } }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.day).toBe("2026-11-20");
    expect(result.data.groups.map((g) => g.groupName)).toEqual(["I A", "II B", null]);
    expect(result.data.groups[1].participants.map((p) => p.firstName)).toEqual(["Anna", "Jan"]);
  });

  it("maps marks, who made them, the workshop and archived rows", async () => {
    const { supabase } = fakeSupabase({
      data: [
        row("1", "Jan", "Kowalski", "I A", {
          status: "absent",
          absence_reason: "sick",
          marked_at: "2026-11-21T08:00:00Z",
          marked_by_first_name: "Natalia",
          marked_by_last_name: "Nowak",
        }),
        row("2", "Ola", "Lis", "I A", {
          archived: true,
          status: "present",
          marked_at: "2026-11-20T08:00:00Z",
        }),
        row("3", "Ewa", "Mak", null),
      ],
      error: null,
    });
    const result = await getCorrectionDay(supabase, "2026-11-20", today);
    if (!result.ok) throw new Error(result.message);
    const [group, noGroup] = result.data.groups;
    expect(group.participants[0]).toEqual({
      id: "1",
      firstName: "Jan",
      lastName: "Kowalski",
      archived: false,
      workshop: { id: "room-a", name: "Plastyczna" },
      mark: { status: "absent", markedAt: "2026-11-21T08:00:00Z", absenceReason: "sick" },
      markedBy: "Natalia Nowak",
    });
    // A mark from an account without a name has no marker.
    expect(group.participants[1]).toMatchObject({ archived: true, markedBy: null, mark: { status: "present" } });
    expect(noGroup.participants[0]).toMatchObject({ workshop: null, mark: null, markedBy: null });
  });

  it("is editable inside the window only", async () => {
    const { supabase } = fakeSupabase({ data: [], error: null });
    const inside = await getCorrectionDay(supabase, "2026-10-01", today);
    const outside = await getCorrectionDay(supabase, "2026-09-30", today);
    expect(inside.ok && inside.data.editable).toBe(true);
    expect(outside.ok && outside.data.editable).toBe(false);
  });

  it("reports a refused reader as the admin-only message", async () => {
    const { supabase } = fakeSupabase({ data: null, error: { code: "42501", message: "only the admin" } });
    expect(await getCorrectionDay(supabase, "2026-11-20", today)).toEqual({ ok: false, message: ADMIN_ONLY });
  });
});

describe("getMonthDays", () => {
  it("asks for the first day of the month and maps the rows", async () => {
    const days = [{ day: "2026-11-02", present: 3, absent: 1, unmarked: 0, editable: true }];
    const { supabase, calls } = fakeSupabase({ data: days, error: null });
    const result = await getMonthDays(supabase, "2026-11");
    expect(calls).toEqual([{ name: "attendance_month_days", args: { p_month: "2026-11-01" } }]);
    expect(result).toEqual({ ok: true, data: days });
  });
});

describe("correctAttendance", () => {
  const answered = (rows: [string, string | null, string | null][]) => ({
    data: rows.map(([participant_id, error_code, error_message]) => ({ participant_id, error_code, error_message })),
    error: null,
  });

  it("sends every mark in one call, dropping a type from a mark that is not absent", async () => {
    const { supabase, calls } = fakeSupabase(
      answered([
        ["a", null, null],
        ["b", null, null],
        ["c", null, null],
      ]),
    );
    const results = await correctAttendance(supabase, "2026-11-20", [
      { participantId: "a", status: "present", absenceReason: "sick" },
      { participantId: "b", status: "absent", absenceReason: "excused" },
      { participantId: "c", status: null },
    ]);
    expect(results).toEqual([
      { participantId: "a", ok: true },
      { participantId: "b", ok: true },
      { participantId: "c", ok: true },
    ]);
    expect(calls).toEqual([
      {
        name: "admin_set_attendance_many",
        args: {
          p_day: "2026-11-20",
          p_marks: [
            { participantId: "a", status: "present", absenceReason: null },
            { participantId: "b", status: "absent", absenceReason: "excused" },
            { participantId: "c", status: null, absenceReason: null },
          ],
          p_only_unmarked: false,
        },
      },
    ]);
  });

  it("passes only-unmarked for the bulk action", async () => {
    const { supabase, calls } = fakeSupabase(answered([["a", "23514", "attendance_already_marked"]]));
    const results = await correctAttendance(supabase, "2026-11-20", [{ participantId: "a", status: "present" }], {
      onlyUnmarked: true,
    });
    expect(calls[0].args.p_only_unmarked).toBe(true);
    expect(results).toEqual([{ participantId: "a", ok: false, message: ALREADY_MARKED }]);
  });

  it("answers each refused mark with its rule, and an unexpected error generically, in the order sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { supabase } = fakeSupabase(
      answered([
        ["g", "23514", "attendance_before_joining"],
        ["f", null, null],
        ["e", "XX000", "boom"],
        ["d", "23514", "attendance_participant_archived"],
        ["c", "23514", "attendance_no_workshop"],
        ["b", "23514", "attendance_day_weekend"],
        ["a", "23514", "attendance_day_outside_window"],
      ]),
    );
    const results = await correctAttendance(
      supabase,
      "2026-11-21",
      ["a", "b", "c", "d", "e", "f", "g", "h"].map((participantId) => ({ participantId, status: "present" as const })),
    );
    expect(results).toEqual([
      { participantId: "a", ok: false, message: DAY_OUTSIDE_WINDOW },
      { participantId: "b", ok: false, message: DAY_WEEKEND },
      { participantId: "c", ok: false, message: NO_WORKSHOP },
      { participantId: "d", ok: false, message: PARTICIPANT_ARCHIVED },
      { participantId: "e", ok: false, message: SAVE_FAILED },
      { participantId: "f", ok: true },
      { participantId: "g", ok: false, message: BEFORE_JOINING },
      // No answer for a mark is never reported as saved.
      { participantId: "h", ok: false, message: SAVE_FAILED },
    ]);
  });

  it("refuses every mark when the call itself is refused", async () => {
    const { supabase } = fakeSupabase({ data: null, error: { code: "42501", message: "only the admin" } });
    const results = await correctAttendance(supabase, "2026-11-20", [
      { participantId: "a", status: "present" },
      { participantId: "b", status: null },
    ]);
    expect(results).toEqual([
      { participantId: "a", ok: false, message: ADMIN_ONLY },
      { participantId: "b", ok: false, message: ADMIN_ONLY },
    ]);
  });
});
