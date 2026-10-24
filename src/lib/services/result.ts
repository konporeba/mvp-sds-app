import type { PostgrestError } from "@supabase/supabase-js";
import { logError } from "@/lib/log";

export type ServiceResult<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

export const SAVE_FAILED = "Nie udało się zapisać. Spróbuj ponownie.";

export function success<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

/**
 * Maps a database error to a Polish message. `messages` is keyed by the trigger's
 * message key (e.g. "room_archive_in_use") or by SQLSTATE (e.g. "23505"); anything
 * unmapped is unexpected, so it is logged and reported generically.
 */
export function failure(
  event: string,
  error: PostgrestError,
  messages: Record<string, string> = {},
): ServiceResult<never> {
  const message = messages[error.message] ?? messages[error.code];
  if (message) {
    return { ok: false, message };
  }
  logError(event, { code: error.code, message: error.message });
  return { ok: false, message: SAVE_FAILED };
}
