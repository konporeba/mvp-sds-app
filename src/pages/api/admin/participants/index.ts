import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { participantFormValues, participantSchema } from "@/lib/schemas/participants";
import { fullName, saveParticipant } from "@/lib/services/participants";
import { createClient } from "@/lib/supabase";

const FORM = "/admin/participants/new";

// Admin-only: the middleware rejects everyone else on /api/admin.
export const POST: APIRoute = async (context) => {
  // Sent back on failure (in the flash cookie, never the URL) so the form keeps what was typed.
  const typed = participantFormValues(await context.request.formData());
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(FORM);
  };

  const parsed = participantSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await saveParticipant(supabase, null, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: `Dodano uczestnika ${fullName(parsed.data)}.` });
  return context.redirect("/admin/participants");
};
