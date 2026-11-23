import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { monthStart } from "@/lib/attendance-months";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { MonthlyTotal, MonthlyTotalsGroup } from "@/types";

// The monthly attendance report. The counting is done by monthly_attendance_totals() (admin
// only, see the migration); this only groups its rows for display.

const NOT_ALLOWED = "Tylko administrator może zobaczyć zestawienie frekwencji.";
const TOTALS_ERRORS = { "42501": NOT_ALLOWED };

interface TotalsRow {
  participant_id: string;
  first_name: string;
  last_name: string;
  group_id: string | null;
  group_name: string | null;
  present_days: number;
  absent_days: number;
  // Missing while the database still has the function from before absence types: read as 0.
  sick_days?: number;
  excused_days?: number;
  other_days?: number;
}

const collator = new Intl.Collator("pl", { numeric: true });

/** Participants grouped by group name (those without a group last), each group by last then first name. */
export async function getMonthlyTotals(
  supabase: SupabaseClient,
  month: string,
): Promise<ServiceResult<MonthlyTotalsGroup[]>> {
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("monthly_attendance_totals", {
    p_month: monthStart(month),
  });
  if (response.error) return failure("attendance_totals_failed", response.error, TOTALS_ERRORS);

  const groups = new Map<string | null, MonthlyTotalsGroup>();
  for (const row of response.data as TotalsRow[]) {
    const group = groups.get(row.group_id) ?? { groupId: row.group_id, groupName: row.group_name, participants: [] };
    const total: MonthlyTotal = {
      participantId: row.participant_id,
      firstName: row.first_name,
      lastName: row.last_name,
      presentDays: row.present_days,
      absentDays: row.absent_days,
      absentByReason: { sick: row.sick_days ?? 0, excused: row.excused_days ?? 0, other: row.other_days ?? 0 },
    };
    group.participants.push(total);
    groups.set(row.group_id, group);
  }

  const sorted = [...groups.values()].sort((a, b) => {
    if (a.groupName === null) return 1;
    if (b.groupName === null) return -1;
    return collator.compare(a.groupName, b.groupName);
  });
  for (const group of sorted) {
    group.participants.sort(
      (a, b) => collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName),
    );
  }
  return success(sorted);
}
