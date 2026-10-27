import type { APIRoute } from "astro";
import { adminFormAction } from "@/lib/admin-action";
import { setFlash } from "@/lib/flash";
import { romanWeek } from "@/lib/rotation";
import { weekSchema } from "@/lib/schemas/rotation";
import { setCurrentWeek } from "@/lib/services/rotation";

const PLAN = "/admin/schedule";

// Sets (or corrects) today's rotation week; the database counts on from it every Monday.
export const POST: APIRoute = async (context) => {
  const parsed = weekSchema.safeParse((await context.request.formData()).get("week"));
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(PLAN);
  }
  const week = parsed.data;
  return adminFormAction(
    context,
    PLAN,
    (supabase) => setCurrentWeek(supabase, week),
    `Ustawiono tydzień ${romanWeek(week)}. Od następnego poniedziałku tydzień zmienia się sam.`,
  );
};
