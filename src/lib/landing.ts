import type { UserRole } from "@/types";

/** Where a signed-in user lands: caregivers open straight into their workshop. */
export function landingPath(role: UserRole | null) {
  return role === "caregiver" ? "/workshop" : "/dashboard";
}
