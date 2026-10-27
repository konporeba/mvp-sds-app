import { z } from "zod";
import type { CaregiverAccount } from "@/types";

// Shared by AccountForm (browser) and /api/admin/accounts (server); mirrors the profiles checks.
const name = (missing: string) => z.string({ error: missing }).trim().min(1, missing).max(80, "Najwyżej 80 znaków");

export const accountUpdateSchema = z.object({
  firstName: name("Podaj imię"),
  lastName: name("Podaj nazwisko"),
  workshopRoomId: z.uuid({ error: "Wybierz pracownię" }),
});

/** "Moje konto": the signed-in user's own name. */
export const ownNameSchema = accountUpdateSchema.pick({ firstName: true, lastName: true });

/** "Moje konto": the signed-in user's own new password, checked against the current one. */
export const ownPasswordSchema = z
  .object({
    currentPassword: z.string({ error: "Podaj obecne hasło" }).min(1, "Podaj obecne hasło"),
    newPassword: z
      .string({ error: "Podaj nowe hasło" })
      .min(8, "Nowe hasło musi mieć co najmniej 8 znaków")
      .max(72, "Nowe hasło może mieć najwyżej 72 znaki"),
    confirmPassword: z.string({ error: "Powtórz nowe hasło" }),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Hasła nie są takie same",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "Nowe hasło musi się różnić od obecnego",
  });

export const accountSchema = accountUpdateSchema.extend({
  email: z
    .string({ error: "Podaj adres e-mail" })
    .trim()
    .toLowerCase()
    .min(1, "Podaj adres e-mail")
    .pipe(z.email("Podaj prawidłowy adres e-mail")),
});

export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>;
export type AccountInput = z.infer<typeof accountSchema>;
export type OwnPasswordInput = z.infer<typeof ownPasswordSchema>;
export type OwnNameInput = z.infer<typeof ownNameSchema>;

export const ACCOUNT_FIELDS = ["firstName", "lastName", "email", "workshopRoomId"] as const;

export type AccountFormValues = Record<(typeof ACCOUNT_FIELDS)[number], string>;

/** Form values for a saved account, or an empty form. */
export function accountFormInitial(account?: CaregiverAccount | null): AccountFormValues {
  return {
    firstName: account?.firstName ?? "",
    lastName: account?.lastName ?? "",
    email: account?.email ?? "",
    workshopRoomId: account?.workshopRoomId ?? "",
  };
}

/** After a failed save the flash carries what was typed; prefer it over the saved values. */
export function accountFormFromFlash(values: Record<string, string> | undefined, fallback: AccountFormValues) {
  if (!values) return fallback;
  return Object.fromEntries(
    ACCOUNT_FIELDS.map((field) => [field, values[field] ?? fallback[field]]),
  ) as AccountFormValues;
}

/** The posted fields as plain strings (files and missing fields become ""). */
export function accountFormValues(form: FormData): AccountFormValues {
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  return Object.fromEntries(ACCOUNT_FIELDS.map((field) => [field, text(field)])) as AccountFormValues;
}
