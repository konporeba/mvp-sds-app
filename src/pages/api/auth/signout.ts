import type { APIRoute } from "astro";
import { logError } from "@/lib/log";
import { createClient } from "@/lib/supabase";

export const POST: APIRoute = async (context) => {
  const supabase = createClient(context.request.headers, context.cookies);
  if (supabase) {
    const { error } = await supabase.auth.signOut();
    if (error) {
      logError("signout_failed", { code: error.code, status: error.status, message: error.message });
    }
  }
  return context.redirect("/auth/signin");
};
