import type { APIRoute } from "astro";
import { withError, withNotice } from "@/lib/notice";
import { participantFormValues, participantSchema } from "@/lib/schemas/participants";
import { fullName, saveParticipant } from "@/lib/services/participants";
import { createClient } from "@/lib/supabase";

const FORM = "/admin/participants/new";

// Admin-only: the middleware rejects everyone else on /api/admin.
export const POST: APIRoute = async (context) => {
  // Sent back on failure so the form keeps what was typed.
  const typed = participantFormValues(await context.request.formData());

  const parsed = participantSchema.safeParse(typed);
  if (!parsed.success) {
    return context.redirect(withError(FORM, parsed.error.issues[0].message, typed));
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(withError(FORM, "Baza danych jest chwilowo niedostępna.", typed));
  }

  const result = await saveParticipant(supabase, null, parsed.data);
  if (!result.ok) {
    return context.redirect(withError(FORM, result.message, typed));
  }
  return context.redirect(withNotice("/admin/participants", `Dodano uczestnika ${fullName(parsed.data)}.`));
};
