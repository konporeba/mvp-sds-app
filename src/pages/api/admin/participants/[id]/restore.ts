import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { fullName, restoreParticipant } from "@/lib/services/participants";

// Restore is offered from the archived list, so errors go back there.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: restoreParticipant,
    done: (participant) => ({
      path: "/admin/participants",
      notice: `Przywrócono uczestnika ${fullName(participant)}.`,
    }),
    failurePath: () => "/admin/participants?archived=1",
  });
