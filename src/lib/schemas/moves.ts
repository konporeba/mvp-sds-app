import { z } from "zod";

// Body of POST /api/moves; `roomId: null` brings the participant back to the plan. A move
// from the offline queue also carries `clientId` (a retry inserts it once) and `tappedAt`
// (when it was tapped on the device).
export const moveSchema = z.object({
  participantId: z.uuid(),
  roomId: z.uuid().nullable(),
  clientId: z.uuid().optional(),
  tappedAt: z.iso.datetime({ offset: true }).optional(),
});

export type MoveInput = z.infer<typeof moveSchema>;
