import type { APIRoute } from "astro";
import { announcementNotice } from "@/lib/calendar";
import { setFlash } from "@/lib/flash";
import { eventSchema } from "@/lib/schemas/calendar";
import { idSchema } from "@/lib/schemas/id";
import { getEvent, updateEvent } from "@/lib/services/calendar";
import { announceEvent } from "@/lib/services/calendar-notify";
import { createClient } from "@/lib/supabase";

// Updates an event. A changed date or time (the database re-announces it) is emailed again;
// a title or note edit is not.
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) {
    return new Response(null, { status: 404 });
  }
  const page = `/admin/calendar/${id.data}`;

  const parsed = eventSchema.safeParse(Object.fromEntries(await context.request.formData()));
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(page);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    setFlash(context, { error: "Baza danych jest chwilowo niedostępna." });
    return context.redirect(page);
  }

  // The previous announcement tells whether this save re-announced the event; without it a
  // title edit could email everyone, so nothing is saved.
  const before = await getEvent(supabase, id.data);
  if (!before.ok) {
    setFlash(context, { error: before.message });
    return context.redirect(page);
  }
  const result = await updateEvent(supabase, id.data, parsed.data);
  if (!result.ok) {
    setFlash(context, { error: result.message });
    return context.redirect(page);
  }

  // Back to the event's day on the month grid.
  const day = `/admin/calendar?day=${result.data.startsOn}`;
  const saved = `Zapisano zmiany w wydarzeniu „${result.data.title}”.`;
  const reannounced = result.data.announcedAt !== null && before.data?.announcedAt !== result.data.announcedAt;
  if (!reannounced) {
    setFlash(context, { notice: saved });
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
