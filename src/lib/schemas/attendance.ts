import { z } from "zod";
import { ATTENDANCE_STATUSES } from "@/types";

// Body of POST /api/attendance; `status: null` clears today's mark.
export const markSchema = z.object({
  participantId: z.uuid(),
  roomId: z.uuid(),
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
});

export type MarkInput = z.infer<typeof markSchema>;
