import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { archiveRoom } from "@/lib/services/rooms";

export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: archiveRoom,
    done: (room) => ({ path: "/admin/rooms", notice: `Zarchiwizowano pokój „${room.name}”.` }),
    failurePath: (id) => `/admin/rooms/${id}`,
  });
