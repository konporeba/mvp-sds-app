import React, { useState } from "react";
import { Check, Coffee, DoorOpen, MapPin, Shapes, Stethoscope } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { roomSchema } from "@/lib/schemas/rooms";
import { cn } from "@/lib/utils";
import { ROOM_KIND_LABELS, ROOM_KINDS, type RoomKind } from "@/types";

const KIND_HINTS: Record<RoomKind, string> = {
  workshop: "Zajęcia grupowe, np. plastyczna",
  specialist: "Np. psycholog, fizjoterapeuta",
  general: "Np. sala ogólna, śniadanie; obecność wszystkich",
  outside: "Np. basen, wycieczka; obecność tych, którzy wyszli",
};

const KIND_ICONS: Record<RoomKind, typeof Shapes> = {
  workshop: Shapes,
  specialist: Stethoscope,
  general: Coffee,
  outside: MapPin,
};

interface Props {
  action: string;
  submitLabel: string;
  initialName?: string;
  initialKind?: string;
  /** Names of the other rooms, to catch a duplicate before submitting. */
  otherNames: string[];
  serverError?: string | null;
}

type Errors = Partial<Record<"name" | "kind", string>>;

export default function RoomForm({
  action,
  submitLabel,
  initialName = "",
  initialKind = "",
  otherNames,
  serverError,
}: Props) {
  const [name, setName] = useState(initialName);
  const [kind, setKind] = useState(initialKind);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useSubmitting();

  function validate() {
    const next: Errors = {};
    const parsed = roomSchema.safeParse({ name, kind });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof Errors;
        next[field] ??= issue.message;
      }
    } else if (otherNames.some((other) => other.toLocaleLowerCase("pl") === parsed.data.name.toLocaleLowerCase("pl"))) {
      next.name = "Ta nazwa jest już zajęta.";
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
        id="name"
        label="Nazwa"
        value={name}
        onChange={(v) => {
          setName(v);
          if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
        }}
        placeholder="np. Plastyczna"
        autoComplete="off"
        error={errors.name}
        icon={<DoorOpen />}
      />

      <fieldset className="flex flex-col gap-1.5" aria-describedby={errors.kind ? "kind-error" : undefined}>
        <legend className="text-label mb-1.5 text-[13px] font-semibold">Rodzaj</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {ROOM_KINDS.map((value) => {
            const Icon = KIND_ICONS[value];
            const checked = kind === value;
            return (
              <label
                key={value}
                className={cn(
                  "bg-input-bg flex min-h-14 cursor-pointer items-center gap-3 rounded-md border px-3.5 py-2.5 transition-colors",
                  "has-[:focus-visible]:ring-ring/40 has-[:focus-visible]:ring-2",
                  checked ? "border-primary bg-accent" : errors.kind ? "border-danger" : "border-input",
                )}
              >
                <input
                  type="radio"
                  name="kind"
                  value={value}
                  checked={checked}
                  onChange={() => {
                    setKind(value);
                    if (errors.kind) setErrors((prev) => ({ ...prev, kind: undefined }));
                  }}
                  className="sr-only"
                />
                <Icon className="text-accent-foreground size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="flex flex-1 flex-col">
                  <span className="text-sm font-semibold">{ROOM_KIND_LABELS[value]}</span>
                  <span className="text-muted-foreground text-xs">{KIND_HINTS[value]}</span>
                </span>
                {checked && <Check className="text-primary size-[18px]" aria-hidden="true" />}
              </label>
            );
          })}
        </div>
        {errors.kind && (
          <p id="kind-error" className="text-danger text-xs font-medium">
            {errors.kind}
          </p>
        )}
      </fieldset>

      <ServerError message={serverError} />

      <SubmitButton pending={submitting} pendingText="Zapisywanie…" icon={<Check className="size-[18px]" />}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
