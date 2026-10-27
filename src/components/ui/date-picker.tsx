import * as React from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { addDays, addMonths, dayHeading, monthHeading, monthWeeks } from "@/lib/calendar";
import { formatDate } from "@/lib/dates";
import { facilityToday } from "@/lib/rotation";
import { cn } from "@/lib/utils";

// A date field in the app's style, in place of the browser's date input (small, styled by the
// browser, and in Safari it shows today's date in an empty field). Dates are "YYYY-MM-DD"; the
// value is posted through a hidden input. The calendar opens on the chosen month (else today's),
// and the month title switches to a month-and-year view for dates far away.

const WEEKDAYS = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];
const MONTHS = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];

const navButton =
  "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex size-9 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none";
const footerButton =
  "text-link hover:bg-muted focus-visible:ring-ring min-h-9 rounded-sm px-3 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none";

interface DatePickerProps {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  placeholder?: string;
  /** Shows "Wyczyść" for a date that may be left empty. */
  clearable?: boolean;
  "aria-describedby"?: string;
}

export function DatePicker({
  id,
  name,
  value,
  onChange,
  invalid,
  placeholder = "Wybierz datę",
  clearable = false,
  ...aria
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);

  function pick(date: string) {
    onChange(date);
    setOpen(false);
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          id={id}
          aria-invalid={invalid ? true : undefined}
          aria-haspopup="dialog"
          {...aria}
          className={cn(
            "bg-input-bg flex h-[46px] w-full items-center gap-2.5 rounded-md border px-3.5 text-left text-[15px] transition-colors focus:ring-2 focus:outline-none",
            invalid ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
            open && !invalid && "border-primary ring-ring/40 ring-2",
          )}
        >
          <CalendarDays className="text-muted-foreground size-[18px] shrink-0" aria-hidden="true" />
          {value ? (
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="text-foreground tabular-nums">{formatDate(value)}</span>
              <span className="text-muted-foreground truncate text-[13px]">{dayHeading(value).split(",")[0]}</span>
            </span>
          ) : (
            <span className="text-muted-foreground/70">{placeholder}</span>
          )}
        </button>
      </PopoverPrimitive.Trigger>
      {name && <input type="hidden" name={name} value={value} />}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Wybierz datę"
          onOpenAutoFocus={(event) => {
            // The calendar focuses the chosen day itself.
            event.preventDefault();
          }}
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 w-[328px] max-w-[calc(100vw-24px)] rounded-2xl border p-3 shadow-[0_24px_48px_-20px_rgba(28,42,35,0.5)] focus:outline-none"
        >
          <Calendar value={value} onPick={pick} />
          <div className="border-border mt-2 flex items-center justify-between border-t pt-2">
            {clearable && value ? (
              <button
                type="button"
                className={cn(footerButton, "text-danger")}
                onClick={() => {
                  pick("");
                }}
              >
                Wyczyść
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              className={footerButton}
              onClick={() => {
                pick(facilityToday());
              }}
            >
              Dziś
            </button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function Calendar({ value, onPick }: { value: string; onPick: (date: string) => void }) {
  const today = facilityToday();
  const [focused, setFocused] = React.useState(value || today);
  const [view, setView] = React.useState<"days" | "months">("days");
  const [year, setYear] = React.useState(Number((value || today).slice(0, 4)));
  const month = focused.slice(0, 7);
  const grid = React.useRef<HTMLDivElement>(null);
  // True when focus should follow the focused day: on opening, after a key press, back from months.
  const moved = React.useRef(true);

  React.useEffect(() => {
    if (view !== "days" || !moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused, view]);

  function move(date: string) {
    moved.current = true;
    setFocused(date);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const weekday = (new Date(`${focused}T12:00:00Z`).getUTCDay() + 6) % 7;
    const steps: Partial<Record<string, () => string>> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => addDays(focused, -weekday),
      End: () => addDays(focused, 6 - weekday),
      PageUp: () => shiftMonth(focused, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonth(focused, event.shiftKey ? 12 : 1),
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    move(step());
  }

  if (view === "months") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <button
            type="button"
            className={navButton}
            aria-label="Poprzedni rok"
            onClick={() => {
              setYear(year - 1);
            }}
          >
            <ChevronLeft className="size-[18px]" aria-hidden="true" />
          </button>
          <span className="font-display text-base font-bold tabular-nums">{year}</span>
          <button
            type="button"
            className={navButton}
            aria-label="Następny rok"
            onClick={() => {
              setYear(year + 1);
            }}
          >
            <ChevronRight className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((label, i) => {
            const key = `${year}-${String(i + 1).padStart(2, "0")}`;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  move(clampDay(key, Number(focused.slice(8))));
                  setView("days");
                }}
                className={cn(
                  "focus-visible:ring-ring h-12 rounded-lg text-sm font-semibold capitalize transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  key === month ? "bg-grad" : "hover:bg-muted",
                  key !== month && key === today.slice(0, 7) && "text-primary ring-primary/40 ring-1 ring-inset",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          className={navButton}
          aria-label="Poprzedni miesiąc"
          onClick={() => {
            setFocused(shiftMonth(focused, -1));
          }}
        >
          <ChevronLeft className="size-[18px]" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={`${monthHeading(month)}: wybierz miesiąc i rok`}
          onClick={() => {
            setYear(Number(month.slice(0, 4)));
            setView("months");
          }}
          className="font-display hover:bg-muted focus-visible:ring-ring rounded-full px-3 py-1.5 text-base font-bold transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          {monthHeading(month)}
        </button>
        <button
          type="button"
          className={navButton}
          aria-label="Następny miesiąc"
          onClick={() => {
            setFocused(shiftMonth(focused, 1));
          }}
        >
          <ChevronRight className="size-[18px]" aria-hidden="true" />
        </button>
      </div>

      <div
        ref={grid}
        role="grid"
        aria-label={monthHeading(month)}
        onKeyDown={onKeyDown}
        className="flex flex-col gap-1"
      >
        <div role="row" className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((weekday, i) => (
            <span
              key={weekday}
              role="columnheader"
              className={cn(
                "flex h-7 items-center justify-center text-[11px] font-semibold tracking-[0.06em] uppercase",
                i >= 5 ? "text-muted-foreground/60" : "text-muted-foreground",
              )}
            >
              {weekday}
            </span>
          ))}
        </div>
        {monthWeeks(month).map((week) => (
          <div key={week[0]} role="row" className="grid grid-cols-7 gap-1">
            {week.map((date) => {
              const inMonth = date.startsWith(month);
              const selected = date === value;
              const isToday = date === today;
              return (
                <button
                  key={date}
                  type="button"
                  role="gridcell"
                  data-date={date}
                  tabIndex={date === focused ? 0 : -1}
                  aria-selected={selected}
                  aria-current={isToday ? "date" : undefined}
                  aria-label={`${dayHeading(date)} ${date.slice(0, 4)}`}
                  onClick={() => {
                    onPick(date);
                  }}
                  className={cn(
                    "focus-visible:ring-ring relative flex h-10 items-center justify-center rounded-full text-sm tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none",
                    selected ? "bg-grad font-semibold" : "hover:bg-muted",
                    !selected && !inMonth && "text-muted-foreground/45",
                    !selected && isToday && "text-primary ring-primary/50 font-bold ring-1 ring-inset",
                  )}
                >
                  {Number(date.slice(8))}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The same day of the month `months` away, kept inside that month (31 Jan + 1 → 28/29 Feb). */
function shiftMonth(date: string, months: number) {
  return clampDay(addMonths(date.slice(0, 7), months), Number(date.slice(8)));
}

function clampDay(month: string, day: number) {
  const last = Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8));
  return `${month}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
