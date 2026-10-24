import { isAuthApiError } from "@supabase/supabase-js";
import type { APIRoute } from "astro";
import { z } from "zod";
import { landingPath } from "@/lib/landing";
import { logError } from "@/lib/log";
import { createClient } from "@/lib/supabase";
import { isUserRole } from "@/types";

const signInSchema = z.object({
  email: z
    .string({ error: "Podaj adres e-mail" })
    .trim()
    .min(1, "Podaj adres e-mail")
    .pipe(z.email("Podaj prawidłowy adres e-mail")),
  password: z.string({ error: "Podaj hasło" }).min(1, "Podaj hasło"),
});

const INVALID_CREDENTIALS = "Nieprawidłowy e-mail lub hasło.";
const SIGNIN_FAILED = "Nie udało się zalogować. Spróbuj ponownie.";

function signinWithError(message: string) {
  return `/auth/signin?error=${encodeURIComponent(message)}`;
}

export const POST: APIRoute = async (context) => {
  const form = await context.request.formData();
  const parsed = signInSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return context.redirect(signinWithError(parsed.error.issues[0].message));
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(signinWithError("Logowanie jest chwilowo niedostępne."));
  }
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    // Wrong credentials are expected; only server or network failures are worth a log line.
    if (!isAuthApiError(error) || error.status >= 500) {
      logError("signin_failed", { code: error.code, status: error.status, message: error.message });
    }
    // Supabase's own message is English; only the wrong-credentials case is worth telling apart.
    return context.redirect(
      signinWithError(error.code === "invalid_credentials" ? INVALID_CREDENTIALS : SIGNIN_FAILED),
    );
  }

  // The client now carries the new session, so RLS lets the user read their own role. On a
  // lookup failure or a missing profile the dashboard's middleware check takes over.
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  return context.redirect(landingPath(isUserRole(profile?.role) ? profile.role : null));
};
