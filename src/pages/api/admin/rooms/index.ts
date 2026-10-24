import type { APIRoute } from "astro";
import { withError, withNotice } from "@/lib/notice";
import { roomSchema } from "@/lib/schemas/rooms";
import { createRoom } from "@/lib/services/rooms";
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

  const parsed = roomSchema.safeParse(typed);
  if (!parsed.success) {
    return context.redirect(withError(LIST, parsed.error.issues[0].message, typed));
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(withError(LIST, "Baza danych jest chwilowo niedostępna.", typed));
  }

  const result = await createRoom(supabase, parsed.data);
  if (!result.ok) {
    return context.redirect(withError(LIST, result.message, typed));
  }
  return context.redirect(withNotice(LIST, `Dodano pokój „${result.data.name}”.`));
};
