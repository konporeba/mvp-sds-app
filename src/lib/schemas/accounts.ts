import { z } from "zod";

// Shared by AccountForm (browser) and /api/admin/accounts (server); mirrors the profiles checks.
const name = (missing: string) => z.string({ error: missing }).trim().min(1, missing).max(80, "Najwyżej 80 znaków");

export const accountUpdateSchema = z.object({
  firstName: name("Podaj imię"),
  lastName: name("Podaj nazwisko"),
  workshopRoomId: z.uuid({ error: "Wybierz pracownię" }),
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
