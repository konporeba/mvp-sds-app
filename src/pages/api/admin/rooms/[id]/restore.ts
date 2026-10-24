import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { restoreRoom } from "@/lib/services/rooms";

// Restore is offered from the archived list, so errors go back there.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: restoreRoom,
    done: (room) => ({ path: "/admin/rooms", notice: `Przywrócono pokój „${room.name}”.` }),
    failurePath: () => "/admin/rooms",
  });
