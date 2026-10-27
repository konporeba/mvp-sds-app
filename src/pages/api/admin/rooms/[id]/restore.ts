import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { restoreRoom } from "@/lib/services/rooms";
import { ROOM_NOUNS } from "@/types";

// Restore is offered from the archived list, so errors go back there.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: restoreRoom,
    done: (room) => ({
      path: "/admin/rooms",
      notice: `Przywrócono ${ROOM_NOUNS[room.kind].accusative} „${room.name}”.`,
    }),
    failurePath: () => "/admin/rooms",
  });
