import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { deleteEvent } from "@/lib/services/calendar";

// A deleted event just disappears; nobody is notified.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: deleteEvent,
    done: (event) => ({ path: "/admin/calendar", notice: `Usunięto wydarzenie „${event.title}”.` }),
    failurePath: (id) => `/admin/calendar/${id}`,
  });
