import React, { useState } from "react";
import { Check, User } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { ownNameSchema, type OwnNameInput } from "@/lib/schemas/accounts";

type Field = keyof OwnNameInput;

interface Props {
  initial: Record<Field, string>;
  serverError?: string | null;
}

/** "Moje konto": the signed-in user's first and last name. */
export default function OwnNameForm({ initial, serverError }: Props) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [submitting, setSubmitting] = useSubmitting();

  const set = (field: Field) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    const parsed = ownNameSchema.safeParse(values);
    const next: Partial<Record<Field, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) next[issue.path[0] as Field] ??= issue.message;
    }
    setErrors(next);
    if (submitting || !parsed.success) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  return (
    <form method="POST" action="/api/account" className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <FormField
          id="firstName"
          label="Imię"
          value={values.firstName}
          onChange={set("firstName")}
          autoComplete="given-name"
          error={errors.firstName}
          icon={<User />}
        />
        <FormField
          id="lastName"
          label="Nazwisko"
          value={values.lastName}
          onChange={set("lastName")}
          autoComplete="family-name"
          error={errors.lastName}
        />
      </div>
      <ServerError message={serverError} />
      <SubmitButton
        pending={submitting}
        pendingText="Zapisywanie…"
        icon={<Check className="size-[18px]" />}
        className="sm:w-fit sm:px-8"
      >
        Zapisz
      </SubmitButton>
    </form>
  );
}
