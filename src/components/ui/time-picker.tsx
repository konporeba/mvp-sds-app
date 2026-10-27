import * as React from "react";
import { Clock } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

// A time field in the app's style ("HH:MM", "" when empty), in place of the browser's time input,
// which Safari fills with the current time while it is still empty. Pick the hour, then the
// minutes; the minutes close it. The value is posted through a hidden input.

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

const cell =
  "focus-visible:ring-ring flex h-9 items-center justify-center rounded-lg text-sm tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none";
const columnTitle = "text-muted-foreground px-0.5 text-[11px] font-semibold tracking-[0.08em] uppercase";
const footerButton =
  "hover:bg-muted focus-visible:ring-ring min-h-9 rounded-sm px-3 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none";

interface TimePickerProps {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

export function TimePicker({ id, name, value, onChange, invalid, disabled, ...aria }: TimePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [hour, minute] = value ? value.split(":") : ["", ""];
  // A minute typed elsewhere (e.g. 10:07) stays pickable.
  const minutes = minute && !MINUTES.includes(minute) ? [...MINUTES, minute].sort() : MINUTES;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          id={id}
          disabled={disabled}
          aria-invalid={invalid ? true : undefined}
          aria-haspopup="dialog"
          {...aria}
          className={cn(
            "bg-input-bg flex h-[46px] w-full items-center gap-2.5 rounded-md border px-3.5 text-left text-[15px] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
            invalid ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
            open && !invalid && "border-primary ring-ring/40 ring-2",
          )}
        >
          <Clock className="text-muted-foreground size-[18px] shrink-0" aria-hidden="true" />
          {value ? (
            <span className="text-foreground tabular-nums">{value}</span>
          ) : (
            <span className="text-muted-foreground/70 tracking-wider tabular-nums">--:--</span>
          )}
        </button>
      </PopoverPrimitive.Trigger>
      {name && <input type="hidden" name={name} value={value} />}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Wybierz godzinę"
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 flex w-[340px] max-w-[calc(100vw-24px)] flex-col gap-3 rounded-2xl border p-3 shadow-[0_24px_48px_-20px_rgba(28,42,35,0.5)] focus:outline-none"
        >
          <div className="flex flex-col gap-1.5" role="group" aria-label="Godzina">
            <span className={columnTitle}>Godzina</span>
            <div className="grid grid-cols-6 gap-1">
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={h === hour}
                  onClick={() => {
                    onChange(`${h}:${minute || "00"}`);
                  }}
                  className={cn(cell, h === hour ? "bg-grad font-semibold" : "hover:bg-muted")}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5" role="group" aria-label="Minuty">
            <span className={columnTitle}>Minuty</span>
            <div className="grid grid-cols-6 gap-1">
              {minutes.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={m === minute}
                  disabled={!hour}
                  onClick={() => {
                    onChange(`${hour}:${m}`);
                    setOpen(false);
                  }}
                  className={cn(
                    cell,
                    m === minute ? "bg-grad font-semibold" : "hover:bg-muted",
                    "disabled:pointer-events-none disabled:opacity-40",
                  )}
                >
                  :{m}
                </button>
              ))}
            </div>
          </div>
          <div className="border-border flex items-center justify-between border-t pt-2">
            {value ? (
              <button
                type="button"
                className={cn(footerButton, "text-danger")}
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                Wyczyść
              </button>
            ) : (
              <span className="text-muted-foreground px-1 text-xs">Najpierw godzina, potem minuty</span>
            )}
            <button
              type="button"
              className={cn(footerButton, "text-link")}
              onClick={() => {
                setOpen(false);
              }}
            >
              Gotowe
            </button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
