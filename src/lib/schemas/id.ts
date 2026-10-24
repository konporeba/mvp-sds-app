import { z } from "zod";

// Route params for /admin/<resource>/[id] and /api/admin/<resource>/[id]/...
export const idSchema = z.uuid();
