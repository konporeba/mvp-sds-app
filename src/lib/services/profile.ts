import type { SupabaseClient } from "@supabase/supabase-js";
import type { OwnNameInput } from "@/lib/schemas/accounts";
import { failure, success, type ServiceResult } from "@/lib/services/result";
import type { UserRole } from "@/types";

// The signed-in user's own account ("Moje konto"). Everyone may read their own profile (RLS);
// the name is written through update_own_name(), which changes nothing else.

export interface OwnProfile {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  role: UserRole;
  workshopName: string | null;
}

interface OwnProfileRow {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  role: UserRole;
  workshop: { name: string } | null;
}

export async function getOwnProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<ServiceResult<OwnProfile | null>> {
  const { data, error } = await supabase
    .from("profiles")
    .select("first_name, last_name, email, role, workshop:rooms(name)")
    .eq("id", userId)
    .maybeSingle<OwnProfileRow>();
  if (error) return failure("own_profile_get_failed", error);
  return success(
    data && {
      firstName: data.first_name,
      lastName: data.last_name,
      email: data.email,
      role: data.role,
      workshopName: data.workshop?.name ?? null,
    },
  );
}

export async function updateOwnName(supabase: SupabaseClient, input: OwnNameInput): Promise<ServiceResult> {
  const { error } = await supabase.rpc("update_own_name", {
    p_first_name: input.firstName,
    p_last_name: input.lastName,
  });
  if (error) return failure("own_name_update_failed", error);
  return success(undefined);
}

/** "Ewa Lis", or null while the user has not given a name. */
export function fullName(firstName: string | null, lastName: string | null) {
  return [firstName, lastName].filter(Boolean).join(" ") || null;
}

/** "EL" for Ewa Lis; the email's first letter while there is no name. */
export function initials(name: string | null, email?: string | null) {
  if (!name) return (email?.charAt(0) ?? "?").toLocaleUpperCase("pl");
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("pl");
}
