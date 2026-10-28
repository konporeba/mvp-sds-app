import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { TourKey } from "@/lib/tours";

// The first-sign-in guide's progress: which tours the signed-in user has finished
// (public.user_tours; RLS limits every query to the user's own rows).

export async function listFinishedTours(supabase: SupabaseClient): Promise<ServiceResult<string[]>> {
  const { data, error } = await supabase.from("user_tours").select("tour");
  if (error) {
    return failure("tours_list_failed", error);
  }
  return success(data.map((row: { tour: string }) => row.tour));
}

/** Records tours as finished; finishing one again is a no-op. */
export async function finishTours(supabase: SupabaseClient, userId: string, tours: TourKey[]): Promise<ServiceResult> {
  const { error } = await supabase.from("user_tours").upsert(
    tours.map((tour) => ({ user_id: userId, tour })),
    { onConflict: "user_id,tour", ignoreDuplicates: true },
  );
  if (error) {
    return failure("tours_finish_failed", error);
  }
  return success(undefined);
}

/** "Pokaż przewodnik od nowa": every tour starts again on its own. */
export async function resetTours(supabase: SupabaseClient, userId: string): Promise<ServiceResult> {
  const { error } = await supabase.from("user_tours").delete().eq("user_id", userId);
  if (error) {
    return failure("tours_reset_failed", error);
  }
  return success(undefined);
}
