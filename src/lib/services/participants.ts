import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { ParticipantInput } from "@/lib/schemas/participants";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { DecisionKind, Participant } from "@/types";

const NOT_FOUND = "Nie znaleziono uczestnika.";

const SAVE_ERRORS = {
  home_room_not_workshop: "Pracownia domowa musi być pracownią, nie pokojem specjalisty.",
  home_room_archived: "Wybrana pracownia jest zarchiwizowana. Wybierz aktywną pracownię albo najpierw ją przywróć.",
  participant_not_found: NOT_FOUND,
  "23503": "Wybrana pracownia nie istnieje.",
  "23514": "Sprawdź daty decyzji: koniec musi być po początku, a okres i obie daty wypełnione razem.",
};

const DELETE_ERRORS = {
  "23503": "Nie można usunąć — uczestnik ma już zapisaną historię. Zarchiwizuj go zamiast tego.",
};

interface DeadlinesRow {
  decision_kind: DecisionKind | null;
  decision_start: string | null;
  decision_end: string | null;
  plan_evaluation_due: string | null;
}

interface ParticipantRow {
  id: string;
  first_name: string;
  last_name: string;
  home_room_id: string | null;
  archived_at: string | null;
  home_room: { name: string } | null;
  // One-to-one (the key is the participant id); null for caregivers, whom RLS shows no deadlines.
  participant_deadlines: DeadlinesRow | DeadlinesRow[] | null;
}

const COLUMNS =
  "id, first_name, last_name, home_room_id, archived_at, home_room:rooms(name), participant_deadlines(decision_kind, decision_start, decision_end, plan_evaluation_due)";

const collator = new Intl.Collator("pl");

function toParticipant(row: ParticipantRow): Participant {
  const deadlines = Array.isArray(row.participant_deadlines)
    ? (row.participant_deadlines[0] ?? null)
    : row.participant_deadlines;
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    homeRoomId: row.home_room_id,
    homeRoomName: row.home_room?.name ?? null,
    archivedAt: row.archived_at,
    deadlines: deadlines && {
      decisionKind: deadlines.decision_kind,
      decisionStart: deadlines.decision_start,
      decisionEnd: deadlines.decision_end,
      planEvaluationDue: deadlines.plan_evaluation_due,
    },
  };
}

/** Sorted by last name, then first name, in Polish order. */
export async function listParticipants(
  supabase: SupabaseClient,
  { archived }: { archived: boolean },
): Promise<ServiceResult<Participant[]>> {
  const query = supabase.from("participants").select(COLUMNS);
  const { data, error } = await (
    archived ? query.not("archived_at", "is", null) : query.is("archived_at", null)
  ).overrideTypes<ParticipantRow[], { merge: false }>();
  if (error) return failure("participant_list_failed", error);
  return success(
    data
      .map(toParticipant)
      .sort((a, b) => collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName)),
  );
}

export async function getParticipant(supabase: SupabaseClient, id: string): Promise<ServiceResult<Participant | null>> {
  const { data, error } = await supabase
    .from("participants")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle<ParticipantRow>();
  if (error) return failure("participant_get_failed", error);
  return success(data ? toParticipant(data) : null);
}

/** Creates (id null) or updates a participant together with its deadlines, in one transaction. */
export async function saveParticipant(
  supabase: SupabaseClient,
  id: string | null,
  input: ParticipantInput,
): Promise<ServiceResult<string>> {
  // The client is untyped, so the function's uuid result arrives as unknown.
  const response: { data: unknown; error: PostgrestError | null } = await supabase.rpc("save_participant", {
    p_id: id,
    p_first_name: input.firstName,
    p_last_name: input.lastName,
    p_home_room_id: input.homeRoomId,
    p_decision_kind: input.decisionKind,
    p_decision_start: input.decisionStart,
    p_decision_end: input.decisionEnd,
    p_plan_evaluation_due: input.planEvaluationDue,
  });
  if (response.error) return failure("participant_save_failed", response.error, SAVE_ERRORS);
  return success(String(response.data));
}

export async function archiveParticipant(supabase: SupabaseClient, id: string): Promise<ServiceResult<Participant>> {
  return updateOne(supabase, id, { archived_at: new Date().toISOString() });
}

export async function restoreParticipant(supabase: SupabaseClient, id: string): Promise<ServiceResult<Participant>> {
  return updateOne(supabase, id, { archived_at: null });
}

// Returns only the names: the deadlines row is gone with the participant (on delete cascade).
export async function deleteParticipant(
  supabase: SupabaseClient,
  id: string,
): Promise<ServiceResult<Pick<Participant, "firstName" | "lastName">>> {
  const { data, error } = await supabase
    .from("participants")
    .delete()
    .eq("id", id)
    .select("first_name, last_name")
    .maybeSingle<Pick<ParticipantRow, "first_name" | "last_name">>();
  if (error) return failure("participant_delete_failed", error, DELETE_ERRORS);
  return data ? success({ firstName: data.first_name, lastName: data.last_name }) : { ok: false, message: NOT_FOUND };
}

async function updateOne(
  supabase: SupabaseClient,
  id: string,
  values: { archived_at: string | null },
): Promise<ServiceResult<Participant>> {
  const { data, error } = await supabase
    .from("participants")
    .update(values)
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle<ParticipantRow>();
  if (error) return failure("participant_save_failed", error, SAVE_ERRORS);
  return data ? success(toParticipant(data)) : { ok: false, message: NOT_FOUND };
}

export function fullName(participant: Pick<Participant, "firstName" | "lastName">) {
  return `${participant.firstName} ${participant.lastName}`;
}
