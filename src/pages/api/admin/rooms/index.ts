import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { roomSchema } from "@/lib/schemas/rooms";
import { createRoom } from "@/lib/services/rooms";
import { ROOM_NOUNS } from "@/types";
import { createClient } from "@/lib/supabase";

const LIST = "/admin/rooms";

// Admin-only: the middleware rejects everyone else on /api/admin.
export const POST: APIRoute = async (context) => {
  const form = await context.request.formData();
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  // Sent back on failure so the form keeps what was typed.
  const typed = { name: text("name"), kind: text("kind") };
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(LIST);
  };

  const parsed = roomSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await createRoom(supabase, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }
  setFlash(context, { notice: `Dodano ${ROOM_NOUNS[result.data.kind].accusative} „${result.data.name}”.` });
  return context.redirect(LIST);
};
