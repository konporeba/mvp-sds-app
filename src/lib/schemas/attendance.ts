import { z } from "zod";
import { ATTENDANCE_STATUSES } from "@/types";

// Body of POST /api/attendance; `status: null` clears the day's mark. A mark from the offline
// queue also carries `tappedAt` (when it was tapped on the device): the later tap wins.
export const markSchema = z.object({
  participantId: z.uuid(),
  roomId: z.uuid(),
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
  tappedAt: z.iso.datetime({ offset: true }).optional(),
});

export type MarkInput = z.infer<typeof markSchema>;
