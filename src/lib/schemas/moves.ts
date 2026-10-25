import { z } from "zod";

// Body of POST /api/moves; `roomId: null` brings the participant back to the plan.
export const moveSchema = z.object({
  participantId: z.uuid(),
  roomId: z.uuid().nullable(),
});

export type MoveInput = z.infer<typeof moveSchema>;
