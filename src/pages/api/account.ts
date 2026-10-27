import type { APIRoute } from "astro";
import { ACCOUNT_PATH, setFlash } from "@/lib/flash";
import { ownNameSchema } from "@/lib/schemas/accounts";
import { updateOwnName } from "@/lib/services/profile";
import { createClient } from "@/lib/supabase";

// "Moje konto": any signed-in user (admin or caregiver) sets their own first and last name.
export const POST: APIRoute = async (context) => {
  if (!context.locals.user) {
    return context.redirect("/auth/signin");
  }
  const form = await context.request.formData();
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  const typed = { firstName: text("firstName"), lastName: text("lastName") };
  const fail = (error: string) => {
    setFlash(context, { error, values: typed }, ACCOUNT_PATH);
    return context.redirect(ACCOUNT_PATH);
  };

  const parsed = ownNameSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await updateOwnName(supabase, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: `Zapisano: ${parsed.data.firstName} ${parsed.data.lastName}.` }, ACCOUNT_PATH);
  return context.redirect(ACCOUNT_PATH);
};
