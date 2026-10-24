import type { SupabaseClient } from "@supabase/supabase-js";
import type { GroupInput } from "@/lib/schemas/rotation";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { ParticipantGroup } from "@/types";

const NOT_FOUND = "Nie znaleziono grupy.";

const GROUP_ERRORS = {
  "23505": "Grupa o tej nazwie już istnieje.",
  "23503": "Nie można usunąć — grupa ma uczestników albo jest w planie zajęć.",
};

const COLUMNS = "id, name";

// Numeric so "Grupa 2" sorts before "Grupa 10"; "I A" … "III B" sort alphabetically anyway.
const collator = new Intl.Collator("pl", { numeric: true });

export async function listGroups(supabase: SupabaseClient): Promise<ServiceResult<ParticipantGroup[]>> {
  const { data, error } = await supabase
    .from("participant_groups")
    .select(COLUMNS)
    .overrideTypes<ParticipantGroup[], { merge: false }>();
  if (error) return failure("group_list_failed", error);
  return success(data.sort((a, b) => collator.compare(a.name, b.name)));
}

export async function createGroup(
  supabase: SupabaseClient,
  input: GroupInput,
): Promise<ServiceResult<ParticipantGroup>> {
  const { data, error } = await supabase
    .from("participant_groups")
    .insert(input)
    .select(COLUMNS)
    .single<ParticipantGroup>();
  if (error) return failure("group_save_failed", error, GROUP_ERRORS);
  return success(data);
}

export async function renameGroup(
  supabase: SupabaseClient,
  id: string,
  input: GroupInput,
): Promise<ServiceResult<ParticipantGroup>> {
  const { data, error } = await supabase
    .from("participant_groups")
    .update(input)
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<ParticipantGroup>();
  if (error) return failure("group_save_failed", error, GROUP_ERRORS);
  return data ? success(data) : { ok: false, message: NOT_FOUND };
}

export async function deleteGroup(supabase: SupabaseClient, id: string): Promise<ServiceResult<ParticipantGroup>> {
  const { data, error } = await supabase
    .from("participant_groups")
    .delete()
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<ParticipantGroup>();
  if (error) return failure("group_delete_failed", error, GROUP_ERRORS);
  return data ? success(data) : { ok: false, message: NOT_FOUND };
}

/** Active participants per group id. */
export async function countGroupMembers(supabase: SupabaseClient): Promise<ServiceResult<Map<string, number>>> {
  const { data, error } = await supabase
    .from("participants")
    .select("group_id")
    .is("archived_at", null)
    .not("group_id", "is", null)
    .overrideTypes<{ group_id: string }[], { merge: false }>();
  if (error) return failure("group_count_failed", error);
  const counts = new Map<string, number>();
  for (const row of data) counts.set(row.group_id, (counts.get(row.group_id) ?? 0) + 1);
  return success(counts);
}
