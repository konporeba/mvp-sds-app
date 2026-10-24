import type { APIRoute } from "astro";
import { withError, withNotice } from "@/lib/notice";
import { idSchema } from "@/lib/schemas/id";
import { participantFormValues, participantSchema } from "@/lib/schemas/participants";
import { fullName, saveParticipant } from "@/lib/services/participants";
import { createClient } from "@/lib/supabase";

// Updates a participant's names, home workshop and deadlines together.
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) {
    return new Response(null, { status: 404 });
  }
  const form = `/admin/participants/${id.data}`;
  const typed = participantFormValues(await context.request.formData());

  const parsed = participantSchema.safeParse(typed);
  if (!parsed.success) {
    return context.redirect(withError(form, parsed.error.issues[0].message, typed));
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(withError(form, "Baza danych jest chwilowo niedostępna.", typed));
  }

  const result = await saveParticipant(supabase, id.data, parsed.data);
  if (!result.ok) {
    return context.redirect(withError(form, result.message, typed));
  }
  return context.redirect(withNotice("/admin/participants", `Zapisano zmiany: ${fullName(parsed.data)}.`));
};
