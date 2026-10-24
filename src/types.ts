// Mirrors the public.app_role enum in supabase/migrations.
export type UserRole = "admin" | "caregiver";

export function isUserRole(value: unknown): value is UserRole {
  return value === "admin" || value === "caregiver";
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Administrator",
  caregiver: "Pracownik",
};

// Mirrors the public.room_kind enum.
export type RoomKind = "workshop" | "specialist";

export const ROOM_KINDS = ["workshop", "specialist"] as const satisfies readonly RoomKind[];

export const ROOM_KIND_LABELS: Record<RoomKind, string> = {
  workshop: "Pracownia",
  specialist: "Specjalista",
};

export interface Room {
  id: string;
  name: string;
  kind: RoomKind;
  archivedAt: string | null;
}
