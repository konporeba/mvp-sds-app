import type { APIRoute } from "astro";
import { getLocations } from "@/lib/services/moves";
import { createClient } from "@/lib/supabase";

// JSON for the live overview island. The middleware has already answered 401/403 for a
// missing session or role.

export const GET: APIRoute = async (context) => {
  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: "Baza danych jest chwilowo niedostępna." }, { status: 503 });
  }

  const result = await getLocations(supabase);
  if (!result.ok) {
    return Response.json({ error: result.message }, { status: 500 });
  }
  return Response.json(result.data);
};
