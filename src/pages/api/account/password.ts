import type { APIRoute } from "astro";
import { ACCOUNT_PATH, setFlash } from "@/lib/flash";
import { ownPasswordSchema } from "@/lib/schemas/accounts";
import { changeOwnPassword } from "@/lib/services/profile";
import { createClient } from "@/lib/supabase";

// "Moje konto": any signed-in user (admin or caregiver) changes their own password.
export const POST: APIRoute = async (context) => {
  const { user } = context.locals;
  if (!user?.email) {
    return context.redirect("/auth/signin");
  }
  const form = await context.request.formData();
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  const fail = (error: string) => {
    setFlash(context, { error }, ACCOUNT_PATH);
    return context.redirect(ACCOUNT_PATH);
  };

  const parsed = ownPasswordSchema.safeParse({
    currentPassword: text("currentPassword"),
    newPassword: text("newPassword"),
    confirmPassword: text("confirmPassword"),
  });
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await changeOwnPassword(supabase, user.email, parsed.data.currentPassword, parsed.data.newPassword);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: "Hasło zostało zmienione." }, ACCOUNT_PATH);
  return context.redirect(ACCOUNT_PATH);
};
