import { CheckCheck } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import { plural } from "@/lib/plural";
import { primaryButton } from "@/lib/ui";
import { cn } from "@/lib/utils";

interface Props {
  /** How many would be marked present. */
  count: number;
  disabled?: boolean;
  onConfirm: () => void;
}

function question(count: number) {
  if (count === 1) return "Oznaczyć 1 osobę jako obecną?";
  return `Oznaczyć ${count} ${plural(count, "osobę", "osoby", "osób")} jako obecne?`;
}

const secondaryButton =
  "bg-input-bg border-input hover:bg-nav-active focus-visible:ring-ring inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none";

/**
 * The hall's "Pozostali obecni": everyone still to check, marked present in one go. The
 * confirmation opens right under the button, in the same panel style as the ✕ absence types,
 * and names the count. Absences are best marked first; any mark can be changed after.
 */
export default function MarkRemaining({ count, disabled = false, onConfirm }: Props) {
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        data-tour="mark-remaining"
        disabled={disabled}
        className="bg-input-bg border-input text-foreground hover:bg-nav-active focus-visible:ring-ring data-[state=open]:ring-ring inline-flex min-h-11 items-center justify-center gap-1.5 rounded-sm border px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60 data-[state=open]:ring-2"
      >
        <CheckCheck className="size-4" aria-hidden="true" />
        Pozostali obecni ({count})
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 flex w-[min(20rem,calc(100vw-24px))] flex-col gap-3 rounded-2xl border p-4 shadow-[0_24px_48px_-20px_rgba(28,42,35,0.5)]"
        >
          <div className="flex flex-col gap-1">
            <p className="text-[15px] font-semibold">{question(count)}</p>
            <p className="text-muted-foreground text-[13px] leading-snug">
              Wszyscy „do sprawdzenia” zostaną oznaczeni jako obecni. Nieobecnych najlepiej oznaczyć wcześniej — każde
              zaznaczenie można potem zmienić.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Popover.Close className={secondaryButton}>Anuluj</Popover.Close>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
              className={cn(primaryButton, "px-4 text-sm")}
            >
              Oznacz obecnych
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
