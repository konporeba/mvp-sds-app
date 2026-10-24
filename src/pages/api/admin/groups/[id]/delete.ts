import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { deleteGroup } from "@/lib/services/groups";

export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: deleteGroup,
    done: (group) => ({ path: "/admin/groups", notice: `Usunięto grupę „${group.name}”.` }),
    failurePath: () => "/admin/groups",
  });
