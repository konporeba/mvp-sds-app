import type { APIRoute } from "astro";
import { markSchema } from "@/lib/schemas/attendance";
import { idSchema } from "@/lib/schemas/id";
import { getWorkshopAttendance, PARTICIPANT_ARCHIVED, ROOM_CHANGED, setAttendance } from "@/lib/services/attendance";
import { createClient } from "@/lib/supabase";

// JSON for the attendance island. The middleware has already answered 401/403 for a missing
// session or role; RLS and the database triggers decide what may be written.

const UNAVAILABLE = "Baza danych jest chwilowo niedostępna.";

export const GET: APIRoute = async (context) => {
  const parsed = idSchema.safeParse(context.url.searchParams.get("roomId"));
  if (!parsed.success) {
    return Response.json({ error: "Nieprawidłowa pracownia." }, { status: 400 });
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }

  const result = await getWorkshopAttendance(supabase, parsed.data);
  if (!result.ok) {
    return Response.json({ error: result.message }, { status: 500 });
  }
  if (!result.data) {
    return Response.json({ error: "Nie znaleziono pracowni." }, { status: 404 });
  }
  return Response.json(result.data);
};

export const POST: APIRoute = async (context) => {
  const body: unknown = await context.request.json().catch(() => null);
  const parsed = markSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }

  const result = await setAttendance(supabase, parsed.data);
  if (!result.ok) {
    const status = result.message === ROOM_CHANGED ? 409 : result.message === PARTICIPANT_ARCHIVED ? 422 : 500;
    return Response.json({ error: result.message }, { status });
  }
  return Response.json({ mark: result.data });
};
