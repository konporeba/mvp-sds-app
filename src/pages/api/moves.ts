import type { APIRoute } from "astro";
import { moveSchema } from "@/lib/schemas/moves";
import { moveErrorStatus, moveParticipant } from "@/lib/services/moves";
import { createClient } from "@/lib/supabase";

// JSON for the move actions. The middleware has already answered 401/403 for a missing
// session or role; RLS and the database trigger decide what may be written.

export const POST: APIRoute = async (context) => {
  const body: unknown = await context.request.json().catch(() => null);
  const parsed = moveSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: "Baza danych jest chwilowo niedostępna." }, { status: 503 });
  }

  const result = await moveParticipant(supabase, parsed.data);
  if (!result.ok) {
    return Response.json({ error: result.message }, { status: moveErrorStatus(result.message) });
  }
  return Response.json({ move: result.data });
};
