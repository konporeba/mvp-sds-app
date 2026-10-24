import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { archiveParticipant, fullName } from "@/lib/services/participants";

export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: archiveParticipant,
    done: (participant) => ({
      path: "/admin/participants",
      notice: `Zarchiwizowano uczestnika ${fullName(participant)}.`,
    }),
    failurePath: (id) => `/admin/participants/${id}`,
  });
