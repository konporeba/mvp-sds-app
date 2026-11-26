import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { failHours, hoursPage, readHoursForm } from "@/lib/hours-form";
import { hoursSchema } from "@/lib/schemas/hours";
import { idSchema } from "@/lib/schemas/id";
import { updateHours } from "@/lib/services/hours";
import { createClient } from "@/lib/supabase";

// Admin-only: changes one slot (one day; adding to more days is a new slot).
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) return new Response(null, { status: 404 });

  const { raw, typed, view } = await readHoursForm(context);
  const parsed = hoursSchema.safeParse(raw);
  if (!parsed.success) return failHours(context, parsed.error.issues[0].message, typed, view);
  if (parsed.data.days.length !== 1) return failHours(context, "Wybierz jeden dzień.", typed, view);

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) return failHours(context, "Baza danych jest chwilowo niedostępna.", typed, view);

  const result = await updateHours(supabase, id.data, parsed.data);
  if (!result.ok) return failHours(context, result.message, typed, view);

  setFlash(context, { notice: "Zapisano godziny zajęć." });
  return context.redirect(hoursPage(result.data.weekday));
};
