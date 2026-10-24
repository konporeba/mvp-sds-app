import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { withError } from "@/lib/notice";
import { idSchema } from "@/lib/schemas/id";
import { roomSchema } from "@/lib/schemas/rooms";
import { updateRoom } from "@/lib/services/rooms";

// Updates a room's name and kind.
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) {
    return new Response(null, { status: 404 });
  }

  const parsed = roomSchema.safeParse(Object.fromEntries(await context.request.formData()));
  if (!parsed.success) {
    return context.redirect(withError(`/admin/rooms/${id.data}`, parsed.error.issues[0].message));
  }

  return adminAction(context, {
    run: (supabase, roomId) => updateRoom(supabase, roomId, parsed.data),
    done: (room) => ({ path: "/admin/rooms", notice: `Zapisano zmiany w pokoju „${room.name}”.` }),
    failurePath: (roomId) => `/admin/rooms/${roomId}`,
  });
};
