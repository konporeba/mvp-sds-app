import type { APIRoute } from "astro";
import { announcementNotice } from "@/lib/calendar";
import { setFlash } from "@/lib/flash";
import { eventSchema } from "@/lib/schemas/calendar";
import { createEvent } from "@/lib/services/calendar";
import { announceEvent } from "@/lib/services/calendar-notify";
import { createClient } from "@/lib/supabase";

const LIST = "/admin/calendar";

// Admin-only: the middleware rejects everyone else on /api/admin. Saves the event, then emails it
// when the database announced it (dated today or later). The event is kept even if sending fails.
export const POST: APIRoute = async (context) => {
  const form = await context.request.formData();
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  // Sent back on failure so the form keeps what was typed.
  const typed = {
    title: text("title"),
    date: text("date"),
    startTime: text("startTime"),
    endTime: text("endTime"),
    note: text("note"),
    allDay: text("allDay"),
  };
  const fail = (error: string) => {
    setFlash(context, { error, values: typed });
    return context.redirect(LIST);
  };

  const parsed = eventSchema.safeParse(typed);
  if (!parsed.success) {
    return fail(parsed.error.issues[0].message);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return fail("Baza danych jest chwilowo niedostępna.");
  }

  const result = await createEvent(supabase, parsed.data);
  if (!result.ok) {
    return fail(result.message);
  }

  // Back to the event's day on the month grid.
  const day = `${LIST}?day=${result.data.startsOn}`;
  const saved = `Dodano wydarzenie „${result.data.title}”.`;
  if (!result.data.announcedAt) {
    setFlash(context, { notice: `${saved} Data jest w przeszłości, więc nikt nie dostał powiadomienia.` });
    return context.redirect(day);
  }
  const announced = await announceEvent(supabase, result.data, undefined, context.url.origin);
  if (!announced.ok) {
    setFlash(context, { error: `${saved} Nie udało się wysłać e-maila: ${announced.message}` });
  } else if (announced.data.failed > 0) {
    setFlash(context, { error: `${saved} ${announcementNotice(announced.data.sent, announced.data.failed)}` });
  } else {
    setFlash(context, { notice: `${saved} ${announcementNotice(announced.data.sent, 0)}` });
  }
  return context.redirect(day);
};
