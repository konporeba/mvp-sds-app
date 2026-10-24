import { z } from "zod";
import { DECISION_KINDS, type Participant } from "@/types";

// Shared by ParticipantForm (browser) and /api/admin/participants (server); mirrors the
// participants and participant_deadlines checks. Empty form fields become null.
const empty = z.union([z.literal(""), z.undefined()]).transform(() => null);

const name = (missing: string) => z.string({ error: missing }).trim().min(1, missing).max(80, "Najwyżej 80 znaków");

const optionalDate = z.union([empty, z.iso.date("Podaj prawidłową datę")]);

const DECISION_FIELDS = ["decisionKind", "decisionStart", "decisionEnd"] as const;

export const participantSchema = z
  .object({
    firstName: name("Podaj imię"),
    lastName: name("Podaj nazwisko"),
    homeRoomId: z.union([empty, z.uuid("Wybierz pracownię z listy")]),
    decisionKind: z.union([empty, z.enum(DECISION_KINDS, { error: "Wybierz okres decyzji" })]),
    decisionStart: optionalDate,
    decisionEnd: optionalDate,
    planEvaluationDue: optionalDate,
  })
  .superRefine((value, ctx) => {
    const missing = DECISION_FIELDS.filter((field) => value[field] === null);
    if (missing.length > 0 && missing.length < DECISION_FIELDS.length) {
      for (const field of missing) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: "Uzupełnij wszystkie pola decyzji albo zostaw je puste",
        });
      }
    }
    // ISO dates compare correctly as strings.
    if (value.decisionStart && value.decisionEnd && value.decisionEnd <= value.decisionStart) {
      ctx.addIssue({ code: "custom", path: ["decisionEnd"], message: "Koniec decyzji musi być po jej początku" });
    }
  });

export type ParticipantInput = z.infer<typeof participantSchema>;

export const PARTICIPANT_FIELDS = [
  "firstName",
  "lastName",
  "homeRoomId",
  "decisionKind",
  "decisionStart",
  "decisionEnd",
  "planEvaluationDue",
] as const;

export type ParticipantFormValues = Record<(typeof PARTICIPANT_FIELDS)[number], string>;

/** Form values for a saved participant, or an empty form. */
export function participantFormInitial(participant?: Participant | null): ParticipantFormValues {
  const d = participant?.deadlines;
  return {
    firstName: participant?.firstName ?? "",
    lastName: participant?.lastName ?? "",
    homeRoomId: participant?.homeRoomId ?? "",
    decisionKind: d?.decisionKind ?? "",
    decisionStart: d?.decisionStart ?? "",
    decisionEnd: d?.decisionEnd ?? "",
    planEvaluationDue: d?.planEvaluationDue ?? "",
  };
}

/** After a failed save the API redirects back with what was typed; prefer it over the saved values. */
export function participantFormFromParams(params: URLSearchParams, fallback: ParticipantFormValues) {
  if (!params.has("error") || !params.has("firstName")) return fallback;
  return Object.fromEntries(
    PARTICIPANT_FIELDS.map((field) => [field, params.get(field) ?? ""]),
  ) as ParticipantFormValues;
}

/** The posted fields as plain strings (files and missing fields become ""). */
export function participantFormValues(form: FormData): ParticipantFormValues {
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  return Object.fromEntries(PARTICIPANT_FIELDS.map((field) => [field, text(field)])) as ParticipantFormValues;
}
