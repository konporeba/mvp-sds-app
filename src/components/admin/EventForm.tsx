import React, { useState } from "react";
import { Check, CircleAlert, Type } from "lucide-react";
import { DateField } from "@/components/forms/DateField";
import { FormField } from "@/components/forms/FormField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { TimePicker } from "@/components/ui/time-picker";
import { eventSchema } from "@/lib/schemas/calendar";
import { cn } from "@/lib/utils";

interface Props {
  action: string;
  submitLabel: string;
  /** `allDay: "on"` comes back from a failed create that had the box ticked. */
  initial?: Partial<Record<Field | "allDay", string>>;
  serverError?: string | null;
}

type Field = "title" | "date" | "startTime" | "endTime" | "note";
type Errors = Partial<Record<Field, string>>;

export default function EventForm({ action, submitLabel, initial = {}, serverError }: Props) {
  const [values, setValues] = useState<Record<Field, string>>({
    title: initial.title ?? "",
    date: initial.date ?? "",
    startTime: initial.startTime ?? "",
    endTime: initial.endTime ?? "",
    note: initial.note ?? "",
  });
  // An event without a start time lasts the whole day. Saying so is a tick, not empty time fields,
  // so an empty field is never taken for a forgotten time.
  const [allDay, setAllDay] = useState(initial.allDay === "on" || (Boolean(initial.title) && !initial.startTime));
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useSubmitting();

  const set = (field: Field) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  function toggleAllDay(checked: boolean) {
    setAllDay(checked);
    if (checked) {
      setValues((prev) => ({ ...prev, startTime: "", endTime: "" }));
      setErrors((prev) => ({ ...prev, startTime: undefined, endTime: undefined }));
    }
  }

  function validate() {
    const next: Errors = {};
    const parsed = eventSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field;
        next[field] ??= issue.message;
      }
    }
    if (!allDay && !values.startTime) next.startTime ??= "Podaj godzinę albo zaznacz „Cały dzień”";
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

  return (
    <form method="POST" action={action} className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <FormField
        id="title"
        label="Tytuł"
        value={values.title}
        onChange={set("title")}
        placeholder="np. Wycieczka do Krakowa"
        autoComplete="off"
        error={errors.title}
        icon={<Type />}
      />

      <DateField id="date" label="Data" value={values.date} onChange={set("date")} error={errors.date} />

      <div role="group" aria-labelledby="time-label" className="flex flex-col gap-1.5">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <span id="time-label" className="text-label text-[13px] font-semibold">
            Godzina
          </span>
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold">
            <input
              type="checkbox"
              name="allDay"
              checked={allDay}
              onChange={(e) => {
                toggleAllDay(e.target.checked);
              }}
              className="accent-primary size-4 cursor-pointer"
            />
            Cały dzień
          </label>
        </div>
        {allDay ? (
          <p className="bg-input-bg/60 border-input text-muted-foreground flex h-[46px] items-center rounded-md border border-dashed px-3.5 text-sm">
            Wydarzenie trwa cały dzień
          </p>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              <TimePicker
                id="startTime"
                name="startTime"
                aria-label="Od godziny"
                value={values.startTime}
                onChange={set("startTime")}
                invalid={Boolean(errors.startTime)}
              />
              <span className="text-muted-foreground" aria-hidden="true">
                –
              </span>
              <TimePicker
                id="endTime"
                name="endTime"
                aria-label="Do godziny (opcjonalnie)"
                value={values.endTime}
                onChange={set("endTime")}
                invalid={Boolean(errors.endTime)}
              />
            </div>
            {errors.startTime || errors.endTime ? (
              <p className="text-danger flex items-center gap-1 text-xs font-medium" role="alert">
                <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                {errors.startTime ?? errors.endTime}
              </p>
            ) : (
              <p className="text-muted-foreground text-xs">Godzina zakończenia jest opcjonalna.</p>
            )}
          </>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="note" className="text-label text-[13px] font-semibold">
          Notatka (opcjonalnie)
        </label>
        <textarea
          id="note"
          name="note"
          rows={3}
          value={values.note}
          onChange={(e) => {
            set("note")(e.target.value);
          }}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={errors.note ? "note-error" : undefined}
          className={cn(
            "bg-input-bg text-foreground w-full rounded-md border px-3.5 py-2.5 text-[15px] transition-colors focus:ring-2 focus:outline-none",
            errors.note ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
          )}
        />
        {errors.note && (
          <p id="note-error" className="text-danger text-xs font-medium">
            {errors.note}
          </p>
        )}
      </div>

      <ServerError message={serverError} />

      <SubmitButton pending={submitting} pendingText="Zapisywanie…" icon={<Check className="size-[18px]" />}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
