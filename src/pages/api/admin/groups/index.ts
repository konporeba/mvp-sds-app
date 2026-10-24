import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { groupSchema } from "@/lib/schemas/rotation";
import { createGroup } from "@/lib/services/groups";
import { createClient } from "@/lib/supabase";

const LIST = "/admin/groups";

// Admin-only: the middleware rejects everyone else on /api/admin.
export const POST: APIRoute = async (context) => {
  const name = (await context.request.formData()).get("name");
  // Sent back on failure so the form keeps what was typed.
  const typed = { name: typeof name === "string" ? name : "" };
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(LIST);
  };

  const parsed = groupSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await createGroup(supabase, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: `Dodano grupę „${result.data.name}”.` });
  return context.redirect(LIST);
};
