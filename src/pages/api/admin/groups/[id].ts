import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { setFlash } from "@/lib/flash";
import { idSchema } from "@/lib/schemas/id";
import { groupSchema } from "@/lib/schemas/rotation";
import { renameGroup } from "@/lib/services/groups";

const LIST = "/admin/groups";

// Renames a group.
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) {
    return new Response(null, { status: 404 });
  }

  const parsed = groupSchema.safeParse(Object.fromEntries(await context.request.formData()));
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(LIST);
  }

  return adminAction(context, {
    run: (supabase, groupId) => renameGroup(supabase, groupId, parsed.data),
    done: (group) => ({ path: LIST, notice: `Zapisano nazwę grupy „${group.name}”.` }),
    failurePath: () => LIST,
  });
};
