// Mirrors the public.app_role enum in supabase/migrations.
export type UserRole = "admin" | "caregiver";

export function isUserRole(value: unknown): value is UserRole {
  return value === "admin" || value === "caregiver";
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Administrator",
  caregiver: "Pracownik",
};
