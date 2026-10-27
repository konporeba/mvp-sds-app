import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { archiveRoom } from "@/lib/services/rooms";
import { ROOM_NOUNS } from "@/types";

export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: archiveRoom,
    done: (room) => ({
      path: "/admin/rooms",
      notice: `Zarchiwizowano ${ROOM_NOUNS[room.kind].accusative} „${room.name}”.`,
    }),
    failurePath: (id) => `/admin/rooms/${id}`,
  });
