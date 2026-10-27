import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { deleteRoom } from "@/lib/services/rooms";
import { ROOM_NOUNS } from "@/types";

// Delete is for rooms added by mistake; the database refuses it once a participant references the room.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: deleteRoom,
    done: (room) => ({ path: "/admin/rooms", notice: `Usunięto ${ROOM_NOUNS[room.kind].accusative} „${room.name}”.` }),
    failurePath: (id) => `/admin/rooms/${id}`,
  });
