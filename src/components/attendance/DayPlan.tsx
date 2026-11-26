import { ChevronDown, Clock } from "lucide-react";
import { WEEKDAYS, formatRange, nowAndNext, slotLabel, slotsForDay } from "@/lib/activity-hours";
import { cn } from "@/lib/utils";
import { ROOM_KIND_LABELS, type ActivitySlot } from "@/types";

interface Props {
  /** Every slot of the week. */
  slots: ActivitySlot[];
  clock: { weekday: number; time: string };
  /** The admin gets a pointer to where the hours are set while there are none. */
  isAdmin: boolean;
}

const MAX_NAMED = 3;

function where(slot: ActivitySlot) {
  if (slot.scope === "facility") return "Cała placówka";
  if (slot.scope === "workshops") return "Wszystkie pracownie";
  if (!slot.room) return "";
  return slot.title ? slot.room.name : ROOM_KIND_LABELS[slot.room.kind];
}

function names(list: ActivitySlot[]) {
  const shown = list.slice(0, MAX_NAMED).map(slotLabel).join(", ");
  return list.length > MAX_NAMED ? `${shown} i ${list.length - MAX_NAMED} inne` : shown;
}

/**
 * "Plan dnia" on the Obecność hub: what runs now and what starts next, from the activity hours
 * the admin set in the plan, with the whole day folded below. Nothing at all while no hours are set.
 */
export default function DayPlan({ slots, clock, isAdmin }: Props) {
  if (slots.length === 0) {
    if (!isAdmin) return null;
    return (
      <p className="glass text-muted-foreground flex items-start gap-2 rounded-3xl p-4 text-sm">
        <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Plan dnia pojawi się tu, gdy ustawisz{" "}
          <a href="/admin/schedule#godziny" className="text-primary font-semibold underline underline-offset-2">
            godziny zajęć
          </a>{" "}
          w Planie zajęć.
        </span>
      </p>
    );
  }

  const day = slotsForDay(slots, clock.weekday);
  const dayName = WEEKDAYS.find((w) => w.day === clock.weekday)?.long;
  const { current, next } = nowAndNext(day, clock.time);
  const finished = day.length > 0 && current.length === 0 && next.length === 0;

  return (
    <section className="glass flex flex-col gap-3 rounded-3xl p-4" aria-labelledby="day-plan" data-tour="day-plan">
      <div className="flex items-center gap-2">
        <span className="bg-accent text-accent-foreground flex size-9 shrink-0 items-center justify-center rounded-sm">
          <Clock className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 id="day-plan" className="text-muted-foreground text-[11px] font-semibold tracking-[0.08em] uppercase">
          Plan dnia{dayName ? ` · ${dayName}` : ""}
        </h2>
      </div>

      {day.length === 0 ? (
        <p className="text-muted-foreground text-sm">Dziś nie ma zajęć w planie.</p>
      ) : (
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className="bg-accent/60 flex min-w-0 flex-col gap-0.5 rounded-xl px-3 py-2.5">
            <dt className="text-muted-foreground text-[11.5px] font-semibold">Teraz</dt>
            <dd className="text-[14.5px] leading-snug font-semibold">
              {current.length === 1
                ? `${slotLabel(current[0])} · do ${current[0].endsAt}`
                : current.length > 1
                  ? names(current)
                  : finished
                    ? "Zajęcia na dziś się skończyły"
                    : "Przerwa"}
            </dd>
          </div>
          <div className="bg-input-bg/70 flex min-w-0 flex-col gap-0.5 rounded-xl border px-3 py-2.5">
            <dt className="text-muted-foreground text-[11.5px] font-semibold">Następnie</dt>
            <dd className="text-[14.5px] leading-snug font-semibold">
              {next.length > 0 ? `${next[0].startsAt} · ${names(next)}` : "Nic więcej dziś"}
            </dd>
          </div>
        </dl>
      )}

      {day.length > 0 && (
        <details className="group">
          <summary className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm px-1 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            Cały dzień · {day.length}
          </summary>
          <ul className="divide-border mt-1 flex flex-col divide-y">
            {day.map((slot) => {
              const now = current.includes(slot);
              const past = slot.endsAt <= clock.time;
              return (
                <li
                  key={slot.id}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-2 py-2",
                    now && "bg-accent/60",
                    past && "text-muted-foreground",
                  )}
                >
                  <span className="w-[6.5rem] shrink-0 text-sm font-semibold tabular-nums">{formatRange(slot)}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-semibold">{slotLabel(slot)}</span>
                    <span className="text-muted-foreground truncate text-xs">{where(slot)}</span>
                  </span>
                  {now && <span className="text-primary shrink-0 text-xs font-semibold">teraz</span>}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}
