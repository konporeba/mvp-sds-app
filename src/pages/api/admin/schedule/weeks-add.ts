import type { APIRoute } from "astro";
import { adminFormAction } from "@/lib/admin-action";
import { addWeek, getRotation } from "@/lib/services/rotation";

// Appends the next week to the rotation.
export const POST: APIRoute = (context) =>
  adminFormAction(
    context,
    "/admin/schedule",
    async (supabase) => {
      const rotation = await getRotation(supabase);
      return rotation.ok ? addWeek(supabase, rotation.data) : rotation;
    },
    "Dodano tydzień do planu.",
  );
