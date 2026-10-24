import React, { useState } from "react";
import { Plus, UsersRound } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { groupSchema } from "@/lib/schemas/rotation";

interface Props {
  initialName?: string;
  /** Names of the existing groups, to catch a duplicate before submitting. */
  otherNames: string[];
  serverError?: string | null;
}

export default function GroupForm({ initialName = "", otherNames, serverError }: Props) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useSubmitting();

  function validate() {
    const parsed = groupSchema.safeParse({ name });
    let next: string | undefined;
    if (!parsed.success) {
      next = parsed.error.issues[0].message;
    } else if (otherNames.some((other) => other.toLocaleLowerCase("pl") === parsed.data.name.toLocaleLowerCase("pl"))) {
      next = "Grupa o tej nazwie już istnieje.";
    }
    setError(next);
    return next === undefined;
  }

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    if (submitting || !validate()) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  return (
    <form method="POST" action="/api/admin/groups" className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <FormField
        id="name"
        label="Nazwa grupy"
        value={name}
        onChange={(v) => {
          setName(v);
          if (error) setError(undefined);
        }}
        placeholder="np. I A"
        autoComplete="off"
        error={error}
        icon={<UsersRound />}
      />
      <ServerError message={serverError} />
      <SubmitButton pending={submitting} pendingText="Dodawanie…" icon={<Plus className="size-[18px]" />}>
        Dodaj grupę
      </SubmitButton>
    </form>
  );
}
