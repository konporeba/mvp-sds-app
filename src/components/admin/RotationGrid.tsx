import React, { useState } from "react";
import { Check, CircleAlert, Wand2 } from "lucide-react";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { Select } from "@/components/ui/select";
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

/** "Pracownia Aeroterapia" → "Pracownia" over "Aeroterapia": the header stays two short lines. */
function twoLines(name: string) {
  const space = name.indexOf(" ");
  if (space === -1) return name;
  return (
    <>
      {name.slice(0, space)}
      <br />
      {name.slice(space + 1)}
    </>
  );
}

/** The plan as the paper shows it: weeks as rows, workshops as columns, a group in each cell. */
export default function RotationGrid({ weeks, workshops, groups, cells, currentWeek, serverError }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(cells.map((c) => [key(c.week, c.roomId), c.groupId])),
  );
  const [submitting, setSubmitting] = useSubmitting();
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? "";
  const groupOptions = [{ value: "", label: "—" }, ...groups.map((g) => ({ value: g.id, label: g.name }))];

  // Per week: the groups placed more than once, and the groups placed nowhere.
  const byWeek = weeks.map((week) => {
    const placed = workshops.map((w) => values[key(week, w.roomId)]).filter((id): id is string => Boolean(id));
    const duplicates = new Set(placed.filter((id, i) => placed.indexOf(id) !== i));
    const missing = groups.filter((g) => !placed.includes(g.id));
    return { week, duplicates, missing };
  });
  const hasDuplicates = byWeek.some((w) => w.duplicates.size > 0);

  // Every group moves one workshop along each week, wrapping around: the usual rotation.
  function fillRotation() {
    const filled = Object.values(values).some(Boolean);
    if (filled && !window.confirm("Wypełnienie automatyczne zastąpi to, co jest teraz w tabeli. Kontynuować?")) return;
    const m = workshops.length;
    const next: Record<string, string> = {};
    weeks.forEach((week, w) => {
      workshops.forEach((workshop, j) => {
        const group = groups.at((((j - w) % m) + m) % m);
        if (group) next[key(week, workshop.roomId)] = group.id;
      });
    });
    setValues(next);
  }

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
          ? "Najpierw wykonaj krok 2: wybierz pracownie, które biorą udział w rotacji."
          : "Najpierw wykonaj krok 1: dodaj grupy uczestników."}
      </p>
    );
  }

  const warnings = byWeek.filter((w) => w.missing.length > 0);

  return (
    <form
      method="POST"
      action="/api/admin/schedule/grid"
      className="flex flex-col gap-3"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          data-tour="schedule-autofill"
          onClick={fillRotation}
          className="bg-input-bg border-input hover:bg-nav-active focus-visible:ring-ring flex min-h-10 items-center gap-2 rounded-sm border px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
        >
          <Wand2 className="size-4" aria-hidden="true" />
          Wypełnij automatycznie
        </button>
        <p className="text-muted-foreground min-w-48 flex-1 text-xs">
          Ustawia, że co tydzień każda grupa przechodzi do następnej pracowni. Potem możesz poprawić pojedyncze komórki.
        </p>
      </div>

      {/* Fixed layout: every column gets the same width and long workshop names wrap onto two lines,
          so the whole plan fits without scrolling. Only narrow screens scroll sideways; from lg up the
          box just clips its rounded corners, so no scroll bar appears. Each cell is positioned, so a
          Select's hidden native select (position: absolute) stays inside its cell instead of
          overflowing the box. */}
      <div className="border-border relative overflow-x-auto rounded-xl border lg:overflow-hidden">
        <table className="w-full min-w-[640px] table-fixed border-collapse text-left text-sm">
          <colgroup>
            <col className="w-24" />
            {workshops.map((w) => (
              <col key={w.roomId} />
            ))}
          </colgroup>
          <thead>
            <tr className="text-muted-foreground bg-accent/40 text-xs leading-tight font-semibold">
              <th scope="col" className="px-3 py-3 align-bottom font-semibold">
                Tydzień
              </th>
              {workshops.map((w) => (
                <th key={w.roomId} scope="col" className="px-2 py-3 align-bottom font-semibold">
                  <span className="line-clamp-2 break-words" title={w.name}>
                    {twoLines(w.name)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {byWeek.map(({ week, duplicates }) => (
              <tr key={week} className={cn("border-border border-t", week === currentWeek && "bg-accent/60")}>
                <th scope="row" className="px-3 py-2.5 font-semibold whitespace-nowrap">
                  {romanWeek(week)}
                  {week === currentWeek && <span className="text-primary ml-1.5 text-[11px] font-semibold">teraz</span>}
                </th>
                {workshops.map((w) => {
                  const k = key(week, w.roomId);
                  const value = values[k] ?? "";
                  const clash = value !== "" && duplicates.has(value);
                  return (
                    <td key={w.roomId} className="relative px-1.5 py-2.5">
                      <Select
                        name={cellField(week, w.roomId)}
                        aria-label={`Tydzień ${romanWeek(week)}, ${w.name}`}
                        size="sm"
                        className="h-10 px-2.5"
                        invalid={clash}
                        value={value}
                        onChange={(next) => {
                          setValues((prev) => ({ ...prev, [k]: next }));
                        }}
                        options={groupOptions}
                      />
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
