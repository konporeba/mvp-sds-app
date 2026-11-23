import { z } from "zod";
import { ABSENCE_REASONS, ATTENDANCE_STATUSES } from "@/types";

// Body of POST /api/attendance; `status: null` clears the day's mark. A mark from the offline
// queue also carries `tappedAt` (when it was tapped on the device): the later tap wins.
// `absenceReason` is the type of an absence. The app sends it with every absent mark, but a tap
// queued on a device before types existed has none and must still be saved, so it is optional;
// the database drops it from a mark that is not absent.
export const markSchema = z.object({
  participantId: z.uuid(),
  roomId: z.uuid(),
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
  absenceReason: z.enum(ABSENCE_REASONS).nullable().optional(),
  tappedAt: z.iso.datetime({ offset: true }).optional(),
});

export type MarkInput = z.infer<typeof markSchema>;
