import { z } from "zod";
import type { RotationCell } from "@/types";

// Shared by the group and plan forms (browser) and /api/admin/groups, /api/admin/schedule
// (server); mirrors the participant_groups and rotation_* checks.

export const groupSchema = z.object({
  name: z
    .string({ error: "Podaj nazwę grupy" })
    .trim()
    .min(1, "Podaj nazwę grupy")
    .max(20, "Nazwa może mieć najwyżej 20 znaków"),
});

export type GroupInput = z.infer<typeof groupSchema>;

export const weekSchema = z.coerce
  .number({ error: "Wybierz tydzień" })
  .int("Wybierz tydzień")
  .min(1, "Wybierz tydzień")
  .max(12, "Wybierz tydzień");

const cellSchema = z.object({
  week: weekSchema,
  roomId: z.uuid(),
  groupId: z.uuid("Wybierz grupę z listy"),
});

export const gridSchema = z.array(cellSchema);

export const workshopsSchema = z
  .array(z.uuid("Wybierz pracownię z listy"))
  // Empty would delete every column and, with them, every cell of the plan.
  .min(1, "Wybierz co najmniej jedną pracownię")
  .refine((ids) => new Set(ids).size === ids.length, "Każda pracownia może być w planie tylko raz");

/** Name of the plan form's cell field for a week and a workshop. */
export function cellField(week: number, roomId: string) {
  return `cell:${week}:${roomId}`;
}

/** The plan form's filled cells ("cell:<week>:<roomId>" = groupId; empty cells are skipped). */
export function gridCellsFromForm(form: FormData): Record<keyof RotationCell, unknown>[] {
  const cells: Record<keyof RotationCell, unknown>[] = [];
  for (const [key, value] of form) {
    const match = /^cell:(\d+):(.+)$/.exec(key);
    if (match && typeof value === "string" && value !== "") {
      cells.push({ week: match[1], roomId: match[2], groupId: value });
    }
  }
  return cells;
}
