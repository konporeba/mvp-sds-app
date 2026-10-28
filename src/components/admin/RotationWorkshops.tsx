import React, { useState } from "react";
import { ArrowDown, ArrowUp, Check } from "lucide-react";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { cn } from "@/lib/utils";

interface Props {
  /** Every active workshop room, in display order: the plan's columns first, in plan order. */
  workshops: { id: string; name: string }[];
  /** Ids of the workshops that are columns now. */
  selected: string[];
  /** Filled cells per workshop id, to warn before a column with cells is removed. */
  cellCounts: Record<string, number>;
}

/** Which workshops are the plan's columns, and in what order. */
export default function RotationWorkshops({ workshops, selected, cellCounts }: Props) {
  const [order, setOrder] = useState(workshops.map((w) => w.id));
  const [checked, setChecked] = useState(() => new Set(selected));
  const [submitting, setSubmitting] = useSubmitting();
  const nameOf = (id: string) => workshops.find((w) => w.id === id)?.name ?? "";
  // The plan column a checked workshop becomes: its place among the checked rows.
  const columnOf = (id: string) => order.filter((other) => checked.has(other)).indexOf(id) + 1;

  function move(index: number, by: -1 | 1) {
    setOrder((prev) => {
      const next = [...prev];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  }

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    const dropped = selected.filter((id) => !checked.has(id) && (cellCounts[id] ?? 0) > 0);
    const confirmed =
      dropped.length === 0 ||
      window.confirm(
        `Usunięcie pracowni wyczyści jej komórki w planie: ${dropped.map(nameOf).join(", ")}. Kontynuować?`,
      );
    if (submitting || !confirmed) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  if (workshops.length === 0) {
    return <p className="text-muted-foreground text-sm">Nie ma aktywnych pracowni. Dodaj je w zakładce Pracownie.</p>;
  }

  return (
    <form
      method="POST"
      action="/api/admin/schedule/workshops"
      className="flex flex-col gap-3"
      onSubmit={handleSubmit}
      noValidate
    >
      <ol className="flex flex-col gap-1.5">
        {order.map((id, index) => (
          <li
            key={id}
            className={cn(
              "flex min-h-10 items-center gap-1 rounded-md border py-0.5 pr-1 pl-3",
              checked.has(id) ? "border-primary bg-accent" : "border-input bg-input-bg",
            )}
          >
            <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-sm font-semibold">
              <input
                type="checkbox"
                checked={checked.has(id)}
                onChange={() => {
                  setChecked((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                }}
                className="accent-primary size-4 shrink-0"
              />
              {/* Phones: the column goes under the name, which then gets the row's width. */}
              <span className="flex min-w-0 flex-col py-1">
                <span className="truncate">{nameOf(id)}</span>
                <span className="text-muted-foreground text-xs font-medium sm:hidden">
                  {checked.has(id) ? `kolumna ${columnOf(id)}` : "poza planem"}
                </span>
              </span>
            </label>
            <span className="text-muted-foreground hidden w-24 shrink-0 text-right text-xs font-medium sm:block">
              {checked.has(id) ? `kolumna ${columnOf(id)}` : "poza planem"}
            </span>
            {/* Only checked rows are posted, in list order. */}
            {checked.has(id) && <input type="hidden" name="roomId" value={id} />}
            <button
              type="button"
              disabled={index === 0}
              onClick={() => {
                move(index, -1);
              }}
              aria-label={`Przesuń wyżej: ${nameOf(id)}`}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex size-9 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-30"
            >
              <ArrowUp className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={index === order.length - 1}
              onClick={() => {
                move(index, 1);
              }}
              aria-label={`Przesuń niżej: ${nameOf(id)}`}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex size-9 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-30"
            >
              <ArrowDown className="size-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>

      <SubmitButton
        pending={submitting}
        pendingText="Zapisywanie…"
        icon={<Check className="size-[18px]" />}
        className="sm:w-fit sm:px-6"
      >
        Zapisz pracownie
      </SubmitButton>
    </form>
  );
}
