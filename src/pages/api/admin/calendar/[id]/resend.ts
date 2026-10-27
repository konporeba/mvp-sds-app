import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { announcementNotice } from "@/lib/calendar";
import { getEvent } from "@/lib/services/calendar";
import { announceEvent } from "@/lib/services/calendar-notify";
import type { ServiceResult } from "@/lib/services/result";

const NOT_ANNOUNCED = "To wydarzenie nie jest ogłaszane (data w przeszłości).";

// Sends the announcement again, to everyone but the author (who may therefore get it twice if the
// first send half worked).
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: async (supabase, id): Promise<ServiceResult<string>> => {
      const found = await getEvent(supabase, id);
      if (!found.ok) return found;
      if (!found.data) return { ok: false, message: "Nie znaleziono wydarzenia." };
      if (!found.data.announcedAt) return { ok: false, message: NOT_ANNOUNCED };
      const announced = await announceEvent(supabase, found.data, undefined, context.url.origin);
      if (!announced.ok) return announced;
      const { sent, failed } = announced.data;
      return failed > 0
        ? { ok: false, message: announcementNotice(sent, failed) }
        : { ok: true, data: announcementNotice(sent, 0) };
    },
    done: (notice) => ({ path: "/admin/calendar", notice }),
    failurePath: () => "/admin/calendar",
  });
