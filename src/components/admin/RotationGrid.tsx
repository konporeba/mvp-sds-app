import React, { useState } from "react";
import { Check, CircleAlert } from "lucide-react";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { romanWeek } from "@/lib/rotation";
import { cellField } from "@/lib/schemas/rotation";
import { cn } from "@/lib/utils";
import type { ParticipantGroup, RotationCell, RotationWorkshop } from "@/types";

interface Props {
  weeks: number[];
  workshops: RotationWorkshop[];
  groups: ParticipantGroup[];
  cells: RotationCell[];
  currentWeek: number | null;
  serverError?: string | null;
}

const key = (week: number, roomId: string) => `${week}:${roomId}`;

/** The plan as the paper shows it: weeks as rows, workshops as columns, a group in each cell. */
export default function RotationGrid({ weeks, workshops, groups, cells, currentWeek, serverError }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(cells.map((c) => [key(c.week, c.roomId), c.groupId])),
  );
  const [submitting, setSubmitting] = useSubmitting();
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? "";

  // Per week: the groups placed more than once, and the groups placed nowhere.
  const byWeek = weeks.map((week) => {
    const placed = workshops.map((w) => values[key(week, w.roomId)]).filter((id): id is string => Boolean(id));
    const duplicates = new Set(placed.filter((id, i) => placed.indexOf(id) !== i));
    const missing = groups.filter((g) => !placed.includes(g.id));
    return { week, duplicates, missing };
  });
  const hasDuplicates = byWeek.some((w) => w.duplicates.size > 0);

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    if (submitting || hasDuplicates) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  if (workshops.length === 0 || groups.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        {workshops.length === 0
          ? "Najpierw wybierz pracownie, które biorą udział w rotacji (poniżej)."
          : "Najpierw dodaj grupy uczestników."}
      </p>
    );
  }

  const warnings = byWeek.filter((w) => w.missing.length > 0);

  return (
    <form
      method="POST"
      action="/api/admin/schedule/grid"
      className="flex flex-col gap-4"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="border-border -mx-1 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-max border-collapse text-left text-sm">
          <thead>
            <tr className="text-muted-foreground text-[11px] font-semibold tracking-[0.08em] uppercase">
              <th scope="col" className="px-3 py-2 font-semibold">
                Tydzień
              </th>
              {workshops.map((w) => (
                <th key={w.roomId} scope="col" className="px-2 py-2 font-semibold">
                  {w.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {byWeek.map(({ week, duplicates }) => (
              <tr key={week} className={cn("border-border border-t", week === currentWeek && "bg-accent/60")}>
                <th scope="row" className="px-3 py-2 font-semibold whitespace-nowrap">
                  {romanWeek(week)}
                  {week === currentWeek && (
                    <span className="text-muted-foreground ml-1.5 text-[11px] font-medium">teraz</span>
                  )}
                </th>
                {workshops.map((w) => {
                  const k = key(week, w.roomId);
                  const value = values[k] ?? "";
                  const clash = value !== "" && duplicates.has(value);
                  return (
                    <td key={w.roomId} className="px-2 py-1.5">
                      <select
                        name={cellField(week, w.roomId)}
                        aria-label={`Tydzień ${romanWeek(week)}, ${w.name}`}
                        aria-invalid={clash ? true : undefined}
                        value={value}
                        onChange={(e) => {
                          setValues((prev) => ({ ...prev, [k]: e.target.value }));
                        }}
                        className={cn(
                          "bg-input-bg text-foreground h-11 w-full min-w-24 rounded-sm border px-2 text-sm focus:ring-2 focus:outline-none",
                          clash ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
                        )}
                      >
                        <option value="">—</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {byWeek
        .filter((w) => w.duplicates.size > 0)
        .map(({ week, duplicates }) => (
          <p key={week} role="alert" className="text-danger flex items-center gap-1.5 text-sm font-medium">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            Tydzień {romanWeek(week)}: {[...duplicates].map(groupName).join(", ")} — grupa może mieć tylko jedną
            pracownię w tygodniu.
          </p>
        ))}

      {warnings.length > 0 && (
        <div className="bg-warning-soft text-warning rounded-md border border-current/20 px-3.5 py-3 text-sm">
          <p className="font-semibold">Grupy bez pracowni:</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {warnings.map(({ week, missing }) => (
              <li key={week}>
                Tydzień {romanWeek(week)}: {missing.map((g) => g.name).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ServerError message={serverError} />

      <SubmitButton pending={submitting} pendingText="Zapisywanie…" icon={<Check className="size-[18px]" />}>
        Zapisz plan
      </SubmitButton>
    </form>
  );
}
