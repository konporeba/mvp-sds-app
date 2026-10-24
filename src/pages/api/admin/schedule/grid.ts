import type { APIRoute } from "astro";
import { adminFormAction } from "@/lib/admin-action";
import { setFlash } from "@/lib/flash";
import { duplicateInWeek, romanWeek } from "@/lib/rotation";
import { gridCellsFromForm, gridSchema } from "@/lib/schemas/rotation";
import { listGroups } from "@/lib/services/groups";
import { saveGrid } from "@/lib/services/rotation";

const PLAN = "/admin/schedule";

// Saves every cell of the plan at once ("cell:<week>:<roomId>" = groupId; empty cells are left out).
export const POST: APIRoute = async (context) => {
  const parsed = gridSchema.safeParse(gridCellsFromForm(await context.request.formData()));
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(PLAN);
  }
  const cells = parsed.data;

  return adminFormAction(
    context,
    PLAN,
    async (supabase) => {
      // Caught here to name the group and the week; the database's unique constraint is the backstop.
      const duplicate = duplicateInWeek(cells);
      if (duplicate) {
        const groups = await listGroups(supabase);
        const name = groups.ok ? groups.data.find((g) => g.id === duplicate.groupId)?.name : undefined;
        const who = name ? `Grupa ${name}` : "Ta grupa";
        return { ok: false, message: `${who} ma już pracownię w tygodniu ${romanWeek(duplicate.week)}.` };
      }
      return saveGrid(supabase, cells);
    },
    "Zapisano plan zajęć.",
  );
};
