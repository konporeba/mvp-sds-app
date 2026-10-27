import React, { useState } from "react";
import { KeyRound } from "lucide-react";
import { PasswordToggle } from "@/components/auth/PasswordToggle";
import { FormField } from "@/components/forms/FormField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { ownPasswordSchema, type OwnPasswordInput } from "@/lib/schemas/accounts";

type Field = keyof OwnPasswordInput;

interface Props {
  serverError?: string | null;
}

const EMPTY: Record<Field, string> = { currentPassword: "", newPassword: "", confirmPassword: "" };

/** "Moje konto": the signed-in user changes their own password. */
export default function OwnPasswordForm({ serverError }: Props) {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [visible, setVisible] = useState(false);
  const [submitting, setSubmitting] = useSubmitting();

  const set = (field: Field) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    const parsed = ownPasswordSchema.safeParse(values);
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

  const toggle = (
    <PasswordToggle
      visible={visible}
      onToggle={() => {
        setVisible((v) => !v);
      }}
    />
  );
  const type = visible ? "text" : "password";

  return (
    <form
      method="POST"
      action="/api/account/password"
      className="flex flex-col gap-4"
      onSubmit={handleSubmit}
      noValidate
    >
      <FormField
        id="currentPassword"
        label="Obecne hasło"
        type={type}
        value={values.currentPassword}
        onChange={set("currentPassword")}
        autoComplete="current-password"
        error={errors.currentPassword}
        icon={<KeyRound />}
        endContent={toggle}
      />
      <div className="grid gap-3.5 sm:grid-cols-2">
        <FormField
          id="newPassword"
          label="Nowe hasło"
          type={type}
          value={values.newPassword}
          onChange={set("newPassword")}
          autoComplete="new-password"
          error={errors.newPassword}
          hint={<p className="text-muted-foreground text-xs">Co najmniej 8 znaków.</p>}
        />
        <FormField
          id="confirmPassword"
          label="Powtórz nowe hasło"
          type={type}
          value={values.confirmPassword}
          onChange={set("confirmPassword")}
          autoComplete="new-password"
          error={errors.confirmPassword}
        />
      </div>
      <ServerError message={serverError} />
      <SubmitButton
        pending={submitting}
        pendingText="Zapisywanie…"
        icon={<KeyRound className="size-[18px]" />}
        className="sm:w-fit sm:px-8"
      >
        Zmień hasło
      </SubmitButton>
    </form>
  );
}
