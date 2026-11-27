import type { APIRoute } from "astro";
import { parseDay } from "@/lib/attendance-correction";
import { facilityToday } from "@/lib/rotation";
import { correctionSchema } from "@/lib/schemas/attendance-correction";
import {
  CORRECTION_RULE_MESSAGES,
  correctAttendance,
  getCorrectionDay,
  isRefusal,
} from "@/lib/services/attendance-correction";
import { createClient } from "@/lib/supabase";

// JSON for the admin's correction screen (/admin/attendance/day). Admin-only: the middleware
// answers 403 for everyone else on /api/admin, and the database functions check it again. Not
// cached by the service worker and not queued: a correction is made online.

const UNAVAILABLE = "Baza danych jest chwilowo niedostępna.";
const BAD_DAY = "Nieprawidłowy dzień.";

export const GET: APIRoute = async (context) => {
  const today = facilityToday();
  const day = parseDay(context.url.searchParams.get("day"), today);
  if (!day) {
    return Response.json({ error: BAD_DAY }, { status: 400 });
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }

  const result = await getCorrectionDay(supabase, day, today);
  if (!result.ok) {
    return Response.json({ error: result.message }, { status: 500 });
  }
  return Response.json(result.data);
};

/**
 * Saves the marks (one database call) and answers with each one's outcome and the day as stored
 * after. 422 when every mark was refused by a rule (outside the window, a weekend, already marked,
 * …), 500 when every mark failed and at least one unexpectedly; otherwise 200, also when only some
 * were saved. The stored day comes with every answer, so the screen catches up with marks made
 * elsewhere.
 */
export const POST: APIRoute = async (context) => {
  const body: unknown = await context.request.json().catch(() => null);
  const parsed = correctionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }

  const { day, marks, onlyUnmarked } = parsed.data;
  const results = await correctAttendance(supabase, day, marks, { onlyUnmarked });

  // The stored day, so the screen shows what was saved; null when it could not be read back.
  const today = facilityToday();
  const stored = parseDay(day, today) ? await getCorrectionDay(supabase, day, today) : null;
  const storedDay = stored?.ok ? stored.data : null;

  const refused = results.filter(isRefusal);
  if (refused.length === results.length) {
    const ruleOnly = refused.every((r) => CORRECTION_RULE_MESSAGES.has(r.message));
    return Response.json({ error: refused[0].message, results, day: storedDay }, { status: ruleOnly ? 422 : 500 });
  }
  return Response.json({ results, day: storedDay });
};
