import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { hoursPage } from "@/lib/hours-form";
import { deleteHours } from "@/lib/services/hours";

// Admin-only: removes one slot.
export const POST: APIRoute = async (context) => {
  const view = (await context.request.formData()).get("view");
  const back = hoursPage(typeof view === "string" ? view : null);
  return adminAction(context, {
    run: deleteHours,
    done: (weekday) => ({ path: hoursPage(weekday), notice: "Usunięto godziny zajęć." }),
    failurePath: () => back,
  });
};
