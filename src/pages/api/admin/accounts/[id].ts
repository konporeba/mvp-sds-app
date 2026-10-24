import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { idSchema } from "@/lib/schemas/id";
import { accountFormValues, accountUpdateSchema } from "@/lib/schemas/accounts";
import { accountName, updateCaregiver } from "@/lib/services/accounts";
import { createClient } from "@/lib/supabase";

// Updates a caregiver's name and workshop; the email address cannot be changed here.
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) {
    return new Response(null, { status: 404 });
  }
  const typed = accountFormValues(await context.request.formData());
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(`/admin/accounts/${id.data}`);
  };

  const parsed = accountUpdateSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await updateCaregiver(supabase, id.data, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: `Zapisano zmiany: ${accountName(result.data)}.` });
  return context.redirect("/admin/accounts");
};
