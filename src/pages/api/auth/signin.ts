import { isAuthApiError } from "@supabase/supabase-js";
import type { APIRoute } from "astro";
import { z } from "zod";
import { logError } from "@/lib/log";
import { createClient } from "@/lib/supabase";

const signInSchema = z.object({
  email: z
    .string({ error: "Email is required" })
    .trim()
    .min(1, "Email is required")
    .pipe(z.email("Enter a valid email address")),
  password: z.string({ error: "Password is required" }).min(1, "Password is required"),
});

export const POST: APIRoute = async (context) => {
  const form = await context.request.formData();
  const parsed = signInSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return context.redirect(`/auth/signin?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(`/auth/signin?error=${encodeURIComponent("Supabase is not configured")}`);
  }
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    // Wrong credentials are expected; only server or network failures are worth a log line.
    if (!isAuthApiError(error) || error.status >= 500) {
      logError("signin_failed", { code: error.code, status: error.status, message: error.message });
    }
    return context.redirect(`/auth/signin?error=${encodeURIComponent(error.message)}`);
  }

  return context.redirect("/dashboard");
};
