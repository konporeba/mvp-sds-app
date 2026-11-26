import type { APIRoute } from "astro";
import { setFlash } from "@/lib/flash";
import { failHours, hoursPage, readHoursForm } from "@/lib/hours-form";
import { plural } from "@/lib/plural";
import { hoursSchema } from "@/lib/schemas/hours";
import { createHours } from "@/lib/services/hours";
import { createClient } from "@/lib/supabase";

// Admin-only (the middleware rejects everyone else on /api/admin): adds the same hours to each chosen day.
export const POST: APIRoute = async (context) => {
  const { raw, typed, view } = await readHoursForm(context);
  const parsed = hoursSchema.safeParse(raw);
  if (!parsed.success) return failHours(context, parsed.error.issues[0].message, typed, view);

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) return failHours(context, "Baza danych jest chwilowo niedostępna.", typed, view);

  const result = await createHours(supabase, parsed.data);
  if (!result.ok) return failHours(context, result.message, typed, view);

  const days = result.data;
  setFlash(context, {
    notice:
      days === 1 ? "Dodano godziny zajęć." : `Dodano godziny zajęć na ${days} ${plural(days, "dzień", "dni", "dni")}.`,
  });
  return context.redirect(hoursPage(view));
};
