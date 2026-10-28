import { z } from "zod";
import { TOUR_KEYS } from "@/lib/tours";

// Body of POST /api/tours: the guide tours the user has just finished or skipped.
export const finishToursSchema = z.object({
  tours: z.array(z.enum(TOUR_KEYS)).min(1).max(TOUR_KEYS.length),
});

export type FinishToursInput = z.infer<typeof finishToursSchema>;
