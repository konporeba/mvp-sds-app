import { Check, FileCheck, Thermometer, Undo2, UserX, X, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/utils";
import { ABSENCE_REASON_LABELS, ABSENCE_REASONS, type AbsenceReason } from "@/types";

// The type of an absence, as the lists show it and as the ✕ toggle asks for it. A status is never
// colour alone: each type has its icon and its word.

export const ABSENCE_STYLES: Record<AbsenceReason, { icon: LucideIcon; tone: string }> = {
  sick: { icon: Thermometer, tone: "text-warning" },
  excused: { icon: FileCheck, tone: "text-info" },
  // A person who is away: the absence itself, with no more specific reason. Not "…", which reads as
  // "more" or as cut-off text.
  other: { icon: UserX, tone: "text-muted-foreground" },
};

/** "Nieobecny · Chorobowe", or plain "Nieobecny" for an absence recorded without a type. */
export function absenceText(reason: AbsenceReason | null | undefined) {
  return reason ? `Nieobecny · ${ABSENCE_REASON_LABELS[reason]}` : "Nieobecny";
}

/** The icon for an absence's type, in its colour; null without a type. */
export function AbsenceIcon({ reason, className }: { reason: AbsenceReason | null | undefined; className?: string }) {
  if (!reason) return null;
  const { icon: Icon, tone } = ABSENCE_STYLES[reason];
  return <Icon className={cn("size-3.5 shrink-0", tone, className)} aria-hidden="true" />;
}

interface Props {
  /** Full name, for the accessible label. */
  name: string;
  /** The current absence's type when the participant is marked absent; undefined when not absent. */
  current: AbsenceReason | null | undefined;
  disabled?: boolean;
  /** A type marks the participant absent with it; null clears the absence. */
  onPick: (reason: AbsenceReason | null) => void;
  className: string;
}

const item =
  "data-[highlighted]:bg-muted flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-semibold outline-none select-none";

/**
 * The ✕ toggle. An absence always has a type, so the toggle opens the three types and the
 * participant is marked absent only when one is picked; on someone already absent it changes the
 * type or clears the absence.
 */
export default function AbsenceMenu({ name, current, disabled, onPick, className }: Props) {
  const absent = current !== undefined;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        disabled={disabled}
        aria-label={absent ? `${absenceText(current)}: ${name}. Zmień` : `Nieobecny: ${name}`}
        className={className}
      >
        <X className="size-[17px]" strokeWidth={2.25} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 w-60 rounded-2xl border p-1.5 shadow-[0_24px_48px_-20px_rgba(28,42,35,0.5)]"
        >
          <DropdownMenu.Label className="text-muted-foreground px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-[0.08em] uppercase">
            Rodzaj nieobecności
          </DropdownMenu.Label>
          {ABSENCE_REASONS.map((reason) => {
            const { icon: Icon, tone } = ABSENCE_STYLES[reason];
            const selected = current === reason;
            return (
              <DropdownMenu.Item
                key={reason}
                className={item}
                onSelect={() => {
                  if (!selected) onPick(reason);
                }}
              >
                <Icon className={cn("size-[18px] shrink-0", tone)} aria-hidden="true" />
                <span className="flex-1">{ABSENCE_REASON_LABELS[reason]}</span>
                {selected && <Check className="text-primary size-[18px]" aria-label="wybrane" />}
              </DropdownMenu.Item>
            );
          })}
          {absent && (
            <>
              <DropdownMenu.Separator className="bg-border mx-1 my-1 h-px" />
              <DropdownMenu.Item
                className={cn(item, "text-muted-foreground")}
                onSelect={() => {
                  onPick(null);
                }}
              >
                <Undo2 className="size-[18px] shrink-0" aria-hidden="true" />
                Usuń nieobecność
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
