import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { setFlash } from "@/lib/flash";
import { idSchema } from "@/lib/schemas/id";
import { roomSchema } from "@/lib/schemas/rooms";
import { updateRoom } from "@/lib/services/rooms";
import { ROOM_NOUNS } from "@/types";

// Updates a room's name and kind.
export const POST: APIRoute = async (context) => {
  const id = idSchema.safeParse(context.params.id);
  if (!id.success) {
    return new Response(null, { status: 404 });
  }

  const parsed = roomSchema.safeParse(Object.fromEntries(await context.request.formData()));
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(`/admin/rooms/${id.data}`);
  }

  return adminAction(context, {
    run: (supabase, roomId) => updateRoom(supabase, roomId, parsed.data),
    done: (room) => ({
      path: "/admin/rooms",
      notice: `Zapisano zmiany: ${ROOM_NOUNS[room.kind].nominative.toLocaleLowerCase("pl")} „${room.name}”.`,
    }),
    failurePath: (roomId) => `/admin/rooms/${roomId}`,
  });
};
