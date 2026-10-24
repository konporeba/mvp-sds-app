import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { deleteParticipant, fullName } from "@/lib/services/participants";

// Delete is for participants added by mistake; once history references them the database refuses.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: deleteParticipant,
    done: (participant) => ({ path: "/admin/participants", notice: `Usunięto uczestnika ${fullName(participant)}.` }),
    failurePath: (id) => `/admin/participants/${id}`,
  });
