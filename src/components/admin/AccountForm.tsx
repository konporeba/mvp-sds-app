import React, { useState } from "react";
import { Check, Mail, User } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { SelectField } from "@/components/forms/SelectField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { accountSchema, accountUpdateSchema, type AccountFormValues } from "@/lib/schemas/accounts";

interface Props {
  action: string;
  submitLabel: string;
  /** Pending text on the button: creating an account also sends the email. */
  pendingText: string;
  initial: AccountFormValues;
  /** Active workshops. */
  workshops: { id: string; name: string }[];
  /** New accounts take an email; an existing account's email is fixed. */
  withEmail: boolean;
  serverError?: string | null;
}

type Field = keyof AccountFormValues;
type Errors = Partial<Record<Field, string>>;

export default function AccountForm({
  action,
  submitLabel,
  pendingText,
  initial,
  workshops,
  withEmail,
  serverError,
}: Props) {
  const [values, setValues] = useState<AccountFormValues>(initial);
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
    const parsed = (withEmail ? accountSchema : accountUpdateSchema).safeParse(values);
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

      {withEmail && (
        <FormField
          id="email"
          label="Adres e-mail"
          type="email"
          value={values.email}
          onChange={set("email")}
          autoComplete="off"
          error={errors.email}
          icon={<Mail />}
          hint={
            <p className="text-muted-foreground text-xs">
              Adres wybrany przez pracownika (prywatny lub służbowy). Wyślemy na niego hasło do logowania.
            </p>
          }
        />
      )}

      <SelectField
        id="workshopRoomId"
        label="Pracownia"
        value={values.workshopRoomId}
        onChange={set("workshopRoomId")}
        options={[{ value: "", label: "— wybierz —" }, ...workshops.map((w) => ({ value: w.id, label: w.name }))]}
        error={errors.workshopRoomId}
      />

      <ServerError message={serverError} />

      <SubmitButton pending={submitting} pendingText={pendingText} icon={<Check className="size-[18px]" />}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
