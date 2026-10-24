import type { APIRoute } from "astro";
import { adminFormAction } from "@/lib/admin-action";
import { setFlash } from "@/lib/flash";
import { workshopsSchema } from "@/lib/schemas/rotation";
import { setWorkshops } from "@/lib/services/rotation";

const PLAN = "/admin/schedule";

// Sets the plan's columns: the posted roomId values, in order. Left-out columns lose their cells.
export const POST: APIRoute = async (context) => {
  const ids = (await context.request.formData()).getAll("roomId").filter((v) => typeof v === "string");
  const parsed = workshopsSchema.safeParse(ids);
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(PLAN);
  }
  const roomIds = parsed.data;
  return adminFormAction(context, PLAN, (supabase) => setWorkshops(supabase, roomIds), "Zapisano pracownie w planie.");
};
