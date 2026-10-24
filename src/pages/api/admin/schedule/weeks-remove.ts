import type { APIRoute } from "astro";
import { adminFormAction } from "@/lib/admin-action";
import { getRotation, removeLastWeek } from "@/lib/services/rotation";

// Removes the last week with its cells (and clears the current week if it was that one).
export const POST: APIRoute = (context) =>
  adminFormAction(
    context,
    "/admin/schedule",
    async (supabase) => {
      const rotation = await getRotation(supabase);
      return rotation.ok ? removeLastWeek(supabase, rotation.data) : rotation;
    },
    "Usunięto ostatni tydzień z planu.",
  );
