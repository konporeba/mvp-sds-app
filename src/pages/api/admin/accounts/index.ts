import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { accountFormValues, accountSchema } from "@/lib/schemas/accounts";
import { accountName, createCaregiver } from "@/lib/services/accounts";
import { createClient } from "@/lib/supabase";

const FORM = "/admin/accounts/new";

// Admin-only: the middleware rejects everyone else on /api/admin.
// Creates the caregiver and emails them a generated password (see createCaregiver).
export const POST: APIRoute = async (context) => {
  // Sent back on failure (in the flash cookie, never the URL) so the form keeps what was typed.
  const typed = accountFormValues(await context.request.formData());
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(FORM);
  };

  const parsed = accountSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await createCaregiver({
    supabase,
    input: parsed.data,
    signInUrl: new URL("/auth/signin", context.url.origin).toString(),
  });
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, {
    notice: `Utworzono konto dla ${accountName(result.data)}. Hasło wysłano na podany adres e-mail.`,
  });
  return context.redirect("/admin/accounts");
};
