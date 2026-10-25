import React, { useState } from "react";
import { CalendarDays, Check, Clock, Type } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { eventSchema } from "@/lib/schemas/calendar";
import { cn } from "@/lib/utils";

interface Props {
  action: string;
  submitLabel: string;
  initial?: Partial<Record<Field, string>>;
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
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useSubmitting();

  const set = (field: Field) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  function validate() {
    const next: Errors = {};
    const parsed = eventSchema.safeParse(values);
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

      <FormField
        id="date"
        label="Data"
        type="date"
        value={values.date}
        onChange={set("date")}
        error={errors.date}
        icon={<CalendarDays />}
      />

      <div className="grid gap-3.5 sm:grid-cols-2">
        <FormField
          id="startTime"
          label="Od godziny (opcjonalnie)"
          type="time"
          value={values.startTime}
          onChange={set("startTime")}
          error={errors.startTime}
          icon={<Clock />}
        />
        <FormField
          id="endTime"
          label="Do godziny (opcjonalnie)"
          type="time"
          value={values.endTime}
          onChange={set("endTime")}
          error={errors.endTime}
          icon={<Clock />}
        />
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
