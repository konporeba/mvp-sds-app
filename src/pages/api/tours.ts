import type { APIRoute } from "astro";
import { finishToursSchema } from "@/lib/schemas/tours";
import { finishTours, resetTours } from "@/lib/services/tours";
import { createClient } from "@/lib/supabase";

// JSON for the first-sign-in guide (Tour.astro). The middleware has already answered 401/503 for a
// missing session or role; RLS keeps every user to their own rows.

const UNAVAILABLE = "Baza danych jest chwilowo niedostępna.";

/** Marks tours as finished (or skipped). */
export const POST: APIRoute = async (context) => {
  const body: unknown = await context.request.json().catch(() => null);
  const parsed = finishToursSchema.safeParse(body);
  const userId = context.locals.user?.id;
  if (!parsed.success || !userId) {
    return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }

  const result = await finishTours(supabase, userId, parsed.data.tours);
  if (!result.ok) {
    return Response.json({ error: result.message }, { status: 500 });
  }
  return new Response(null, { status: 204 });
};

/** "Pokaż przewodnik od nowa". */
export const DELETE: APIRoute = async (context) => {
  const userId = context.locals.user?.id;
  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase || !userId) {
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }

  const result = await resetTours(supabase, userId);
  if (!result.ok) {
    return Response.json({ error: result.message }, { status: 500 });
  }
  return new Response(null, { status: 204 });
};
