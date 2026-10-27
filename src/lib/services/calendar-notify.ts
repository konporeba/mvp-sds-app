import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail as defaultSendEmail } from "@/lib/email";
import { logError } from "@/lib/log";
import { buildAnnouncement } from "@/lib/calendar";
import { listRecipients, recordNotified } from "@/lib/services/calendar";
import type { ServiceResult } from "@/lib/services/result";
import { success } from "@/lib/services/result";
import type { CalendarEvent } from "@/types";

export interface AnnounceResult {
  sent: number;
  failed: number;
}

/**
 * Emails an announced event to every account except its author, one message each so addresses are
 * not shared, and records the outcome on the event (all sent, or how many were missed). The
 * caller decides whether the event needs announcing: this sends whenever it is called.
 */
export async function announceEvent(
  supabase: SupabaseClient,
  event: CalendarEvent,
  sendEmail: typeof defaultSendEmail = defaultSendEmail,
  appUrl?: string,
): Promise<ServiceResult<AnnounceResult>> {
  const recipients = await listRecipients(supabase, event.announcedBy);
  if (!recipients.ok) return recipients;

  const message = buildAnnouncement(event, event.announceKind ?? "new", appUrl);
  const results = await Promise.all(recipients.data.map((to) => sendEmail({ to, ...message })));
  const failed = results.filter((result) => !result.ok).length;
  const outcome = { sent: results.length - failed, failed };

  const recorded = await recordNotified(supabase, event.id, failed);
  if (!recorded.ok) logError("calendar_record_notified_failed", { eventId: event.id });
  return success(outcome);
}
