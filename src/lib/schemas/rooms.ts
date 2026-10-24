import { z } from "zod";
import { ROOM_KINDS } from "@/types";

// Shared by RoomForm (browser) and /api/admin/rooms (server); mirrors the rooms table checks.
export const roomSchema = z.object({
  name: z
    .string({ error: "Podaj nazwę pokoju" })
    .trim()
    .min(1, "Podaj nazwę pokoju")
    .max(80, "Nazwa może mieć najwyżej 80 znaków"),
  kind: z.enum(ROOM_KINDS, { error: "Wybierz rodzaj pokoju" }),
});

export type RoomInput = z.infer<typeof roomSchema>;
