import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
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
  const typed = participantFormValues(await context.request.formData());
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(`/admin/participants/${id.data}`);
  };

  const parsed = participantSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await saveParticipant(supabase, id.data, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: `Zapisano zmiany: ${fullName(parsed.data)}.` });
  return context.redirect("/admin/participants");
};
