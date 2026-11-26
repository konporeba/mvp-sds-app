import { z } from "zod";
import { ABSENCE_REASONS, ATTENDANCE_STATUSES } from "@/types";

// Body of POST /api/admin/attendance: the admin's corrections for one day. `status: null` clears
// the participant's mark. Whether the day may be corrected (weekday, current or previous month)
// is decided by admin_set_attendance(), which answers each mark on its own.

export const MAX_CORRECTIONS = 200;

const correctionMark = z.object({
  participantId: z.uuid(),
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
  absenceReason: z.enum(ABSENCE_REASONS).nullable().optional(),
});

export const correctionSchema = z.object({
  day: z.iso.date(),
  marks: z
    .array(correctionMark)
    .min(1)
    .max(MAX_CORRECTIONS)
    .refine((marks) => new Set(marks.map((m) => m.participantId)).size === marks.length, {
      message: "Każdy uczestnik może być tylko raz.",
    }),
});

export type CorrectionInput = z.infer<typeof correctionSchema>;
export type CorrectionMark = z.infer<typeof correctionMark>;
