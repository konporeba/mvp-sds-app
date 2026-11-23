import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { getMonthlyTotals } from "@/lib/services/attendance-totals";

function row(id: string, first: string, last: string, group: string | null, present = 0, absent = 0) {
  return {
    participant_id: id,
    first_name: first,
    last_name: last,
    group_id: group ? `g-${group}` : null,
    group_name: group,
    present_days: present,
    absent_days: absent,
  };
}

function fakeSupabase(data: unknown, error: { code: string; message: string } | null = null) {
  const calls: { name: string; args: unknown }[] = [];
  const supabase = {
    rpc: (name: string, args: unknown) => {
      calls.push({ name, args });
      return Promise.resolve({ data, error });
    },
  } as unknown as SupabaseClient;
  return { supabase, calls };
}

describe("getMonthlyTotals", () => {
  it("asks for the first day of the month", async () => {
    const { supabase, calls } = fakeSupabase([]);
    await getMonthlyTotals(supabase, "2026-10");
    expect(calls).toEqual([{ name: "monthly_attendance_totals", args: { p_month: "2026-10-01" } }]);
  });

  it("orders groups naturally with the group-less bucket last, and people by last then first name", async () => {
    const { supabase } = fakeSupabase([
      row("1", "Zofia", "Nowak", null),
      row("2", "Jan", "Kowalski", "II B"),
      row("3", "Ewa", "Zielińska", "I A"),
      row("4", "Adam", "Żak", "II B"),
      row("5", "Anna", "Kowalski", "II B", 3, 1),
      row("6", "Ola", "Lis", "10 C"),
    ]);
    const result = await getMonthlyTotals(supabase, "2026-10");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((g) => g.groupName)).toEqual(["10 C", "I A", "II B", null]);
    const third = result.data[2].participants.map((p) => `${p.lastName} ${p.firstName}`);
    expect(third).toEqual(["Kowalski Anna", "Kowalski Jan", "Żak Adam"]);
    expect(result.data[2].participants[0]).toMatchObject({ presentDays: 3, absentDays: 1 });
  });

  it("carries the absent days by type", async () => {
    const { supabase } = fakeSupabase([
      { ...row("1", "Jan", "Kowalski", "I A", 10, 4), sick_days: 2, excused_days: 1, other_days: 0 },
    ]);
    const result = await getMonthlyTotals(supabase, "2026-10");
    expect(result.ok && result.data[0].participants[0].absentByReason).toEqual({ sick: 2, excused: 1, other: 0 });
  });

  it("reads missing type counts as zero", async () => {
    const { supabase } = fakeSupabase([row("1", "Jan", "Kowalski", "I A", 10, 4)]);
    const result = await getMonthlyTotals(supabase, "2026-10");
    expect(result.ok && result.data[0].participants[0].absentByReason).toEqual({ sick: 0, excused: 0, other: 0 });
  });

  it("returns an empty list when nobody is listed", async () => {
    const { supabase } = fakeSupabase([]);
    expect(await getMonthlyTotals(supabase, "2026-10")).toEqual({ ok: true, data: [] });
  });

  it("maps a refusal for a non-admin to a Polish message", async () => {
    const { supabase } = fakeSupabase(null, { code: "42501", message: "only the admin may read attendance totals" });
    const result = await getMonthlyTotals(supabase, "2026-10");
    expect(result).toEqual({ ok: false, message: "Tylko administrator może zobaczyć zestawienie frekwencji." });
  });
});
