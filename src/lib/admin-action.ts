import type { SupabaseClient } from "@supabase/supabase-js";
import type { APIContext } from "astro";
import { withError, withNotice } from "@/lib/notice";
import { idSchema } from "@/lib/schemas/id";
import type { ServiceResult } from "@/lib/services/result";
import { createClient } from "@/lib/supabase";

interface AdminAction<T> {
  run: (supabase: SupabaseClient, id: string) => Promise<ServiceResult<T>>;
  /** Where to go and what to say on success. */
  done: (data: T) => { path: string; notice: string };
  /** Where to show the error (usually the record's own page). */
  failurePath: (id: string) => string;
}

/** Runs a POST action on /api/admin/<resource>/[id]/...: 404 for a malformed id, then redirect with the outcome. */
export async function adminAction<T>(context: APIContext, action: AdminAction<T>) {
  const parsed = idSchema.safeParse(context.params.id);
  if (!parsed.success) {
    return new Response(null, { status: 404 });
  }
  const id = parsed.data;

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(withError(action.failurePath(id), "Baza danych jest chwilowo niedostępna."));
  }

  const result = await action.run(supabase, id);
  if (!result.ok) {
    return context.redirect(withError(action.failurePath(id), result.message));
  }
  const { path, notice } = action.done(result.data);
  return context.redirect(withNotice(path, notice));
}
