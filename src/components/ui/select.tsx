import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

// A dropdown in the app's style, in place of the native <select> (whose list the browser draws).
// The chosen value is posted through a hidden input, so it works in native form posts. Radix does
// not allow "" as an item value; an option with value "" (e.g. "—", none) is mapped to NONE inside.

const NONE = "__none__";
const toItem = (value: string) => (value === "" ? NONE : value);
const fromItem = (value: string) => (value === NONE ? "" : value);

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  id?: string;
  name?: string;
  options: SelectOption[];
  /** Controlled value; leave out and use defaultValue for a plain form field. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  invalid?: boolean;
  /** "md": form fields (46px); "sm": dense cells and toolbars. */
  size?: "md" | "sm";
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

export function Select({
  id,
  name,
  options,
  value,
  defaultValue = "",
  onChange,
  placeholder = "Wybierz…",
  invalid,
  size = "md",
  className,
  ...aria
}: SelectProps) {
  const [own, setOwn] = React.useState(defaultValue);
  const current = value ?? own;
  // Radix shows the placeholder for "": used when nothing is chosen and no option means "none".
  const hasEmpty = options.some((o) => o.value === "");

  return (
    <SelectPrimitive.Root
      value={current === "" && !hasEmpty ? "" : toItem(current)}
      onValueChange={(next) => {
        const plain = fromItem(next);
        setOwn(plain);
        onChange?.(plain);
      }}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-invalid={invalid ? true : undefined}
        {...aria}
        className={cn(
          "group bg-input-bg text-foreground data-[placeholder]:text-muted-foreground/70 flex w-full items-center justify-between gap-2 border text-left transition-colors focus:ring-2 focus:outline-none",
          size === "md" ? "h-[46px] rounded-md px-3.5 text-[15px]" : "h-8 rounded-sm px-2 text-sm",
          invalid ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown
            className={cn(
              "text-muted-foreground shrink-0 transition-transform group-data-[state=open]:rotate-180",
              size === "md" ? "size-[18px]" : "size-4",
            )}
            aria-hidden="true"
          />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1 z-50 max-h-[min(var(--radix-select-content-available-height),20rem)] min-w-[max(var(--radix-select-trigger-width),8rem)] overflow-hidden rounded-xl border shadow-[0_18px_40px_-18px_rgba(28,42,35,0.45)]"
        >
          <SelectPrimitive.Viewport className="flex flex-col gap-1 p-1.5">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={toItem(option.value)}
                className={cn(
                  "relative flex min-h-10 cursor-pointer items-center rounded-sm py-2 pr-9 pl-3 text-sm outline-none select-none",
                  "data-[highlighted]:bg-muted data-[state=checked]:bg-accent data-[state=checked]:text-accent-foreground data-[state=checked]:font-semibold",
                )}
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-3 flex items-center">
                  <Check className="size-4" aria-hidden="true" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
      {name && <input type="hidden" name={name} value={current} />}
    </SelectPrimitive.Root>
  );
}
