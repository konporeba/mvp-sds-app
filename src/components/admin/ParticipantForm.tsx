import React, { useState } from "react";
import { CalendarCheck, Check, User } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { SelectField } from "@/components/forms/SelectField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { participantSchema, type ParticipantFormValues } from "@/lib/schemas/participants";
import { cn } from "@/lib/utils";
import { DECISION_KIND_LABELS, DECISION_KINDS } from "@/types";

interface Props {
  action: string;
  submitLabel: string;
  initial: ParticipantFormValues;
  /** Active workshops, plus the participant's current home if it has been archived. */
  workshops: { id: string; name: string }[];
  serverError?: string | null;
}

type Field = keyof ParticipantFormValues;
type Errors = Partial<Record<Field, string>>;

const sectionTitle = "text-label text-[13px] font-semibold";

export default function ParticipantForm({ action, submitLabel, initial, workshops, serverError }: Props) {
  const [values, setValues] = useState<ParticipantFormValues>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useSubmitting();

  function set(field: Field) {
    return (value: string) => {
      setValues((prev) => ({ ...prev, [field]: value }));
      if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    };
  }

  function validate() {
    const next: Errors = {};
    const parsed = participantSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field;
        next[field] ??= issue.message;
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    if (submitting || !validate()) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  function clearDecision() {
    setValues((prev) => ({ ...prev, decisionKind: "", decisionStart: "", decisionEnd: "" }));
    setErrors((prev) => ({ ...prev, decisionKind: undefined, decisionStart: undefined, decisionEnd: undefined }));
  }

  const hasDecision = Boolean(values.decisionKind || values.decisionStart || values.decisionEnd);

  return (
    <form method="POST" action={action} className="flex flex-col gap-5" onSubmit={handleSubmit} noValidate>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <FormField
          id="firstName"
          label="Imię"
          value={values.firstName}
          onChange={set("firstName")}
          autoComplete="off"
          error={errors.firstName}
          icon={<User />}
        />
        <FormField
          id="lastName"
          label="Nazwisko"
          value={values.lastName}
          onChange={set("lastName")}
          autoComplete="off"
          error={errors.lastName}
        />
      </div>

      <SelectField
        id="homeRoomId"
        label="Pracownia domowa"
        value={values.homeRoomId}
        onChange={set("homeRoomId")}
        options={[{ value: "", label: "— brak —" }, ...workshops.map((w) => ({ value: w.id, label: w.name }))]}
        error={errors.homeRoomId}
      />

      <div className="border-border border-t pt-4">
        <fieldset className="flex flex-col gap-3.5">
          <legend className={cn(sectionTitle, "mb-1")}>Decyzja</legend>
          <div className="flex items-start justify-between gap-3">
            <p className="text-muted-foreground text-xs">
              Bieżąca decyzja. Przy przedłużeniu wpisz nowy okres i daty. Zostaw puste, jeśli uczestnik nie ma jeszcze
              decyzji.
            </p>
            {hasDecision && (
              <button
                type="button"
                onClick={clearDecision}
                className="text-link focus-visible:ring-ring -mt-3 min-h-11 shrink-0 rounded-sm px-2 text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
              >
                Wyczyść decyzję
              </button>
            )}
          </div>
          <SelectField
            id="decisionKind"
            label="Okres decyzji"
            value={values.decisionKind}
            onChange={set("decisionKind")}
            options={[
              { value: "", label: "— brak decyzji —" },
              ...DECISION_KINDS.map((kind) => ({ value: kind, label: DECISION_KIND_LABELS[kind] })),
            ]}
            error={errors.decisionKind}
          />
          <div className="grid gap-3.5 sm:grid-cols-2">
            <FormField
              id="decisionStart"
              label="Obowiązuje od"
              type="date"
              value={values.decisionStart}
              onChange={set("decisionStart")}
              error={errors.decisionStart}
            />
            <FormField
              id="decisionEnd"
              label="Obowiązuje do"
              type="date"
              value={values.decisionEnd}
              onChange={set("decisionEnd")}
              error={errors.decisionEnd}
            />
          </div>
        </fieldset>
      </div>

      <div className="border-border border-t pt-4">
        <fieldset className="flex flex-col gap-3.5">
          <legend className={cn(sectionTitle, "mb-1")}>Ocena planu</legend>
          <FormField
            id="planEvaluationDue"
            label="Następna ocena planu do"
            type="date"
            value={values.planEvaluationDue}
            onChange={set("planEvaluationDue")}
            error={errors.planEvaluationDue}
            icon={<CalendarCheck />}
          />
        </fieldset>
      </div>

      <ServerError message={serverError} />

      <SubmitButton pending={submitting} pendingText="Zapisywanie…" icon={<Check className="size-[18px]" />}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
