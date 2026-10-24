import type { SupabaseClient } from "@supabase/supabase-js";
import type { APIContext } from "astro";
import { setFlash } from "@/lib/flash";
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
    setFlash(context, { error: "Baza danych jest chwilowo niedostępna." });
    return context.redirect(action.failurePath(id));
  }

  const result = await action.run(supabase, id);
  if (!result.ok) {
    setFlash(context, { error: result.message });
    return context.redirect(action.failurePath(id));
  }
  const { path, notice } = action.done(result.data);
  setFlash(context, { notice });
  return context.redirect(path);
}

/** Runs a POST action that has no record id (e.g. the plan): redirect to `path` with the outcome. */
export async function adminFormAction(
  context: APIContext,
  path: string,
  run: (supabase: SupabaseClient) => Promise<ServiceResult<unknown>>,
  notice: string,
) {
  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    setFlash(context, { error: "Baza danych jest chwilowo niedostępna." });
    return context.redirect(path);
  }

  const result = await run(supabase);
  setFlash(context, result.ok ? { notice } : { error: result.message });
  return context.redirect(path);
}
