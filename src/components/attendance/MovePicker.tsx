import { Check } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { PickerRoom } from "@/types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Who is being moved, for the title. */
  name: string;
  /** Active rooms; shown grouped by kind (halls are not listed: nobody is moved to one). */
  rooms: PickerRoom[];
  /** The room the participant is in now, marked in the list. */
  currentRoomId: string | null;
  onPick: (roomId: string) => void;
}

const GROUPS = [
  { kind: "specialist", label: "Specjaliści" },
  { kind: "outside", label: "Zajęcia poza ŚDS" },
  { kind: "workshop", label: "Pracownie" },
] as const;

/** A bottom sheet of rooms: one tap on a room moves the participant there. */
export default function MovePicker({ open, onOpenChange, name, rooms, currentRoomId, onPick }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-3xl">
        <SheetHeader>
          <SheetTitle>Przenieś: {name}</SheetTitle>
          <SheetDescription className="sr-only">Wybierz pokój, do którego idzie uczestnik.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4 pb-6">
          {GROUPS.map(({ kind, label }) => {
            const group = rooms.filter((room) => room.kind === kind);
            if (group.length === 0) return null;
            return (
              <section key={kind} className="flex flex-col gap-1">
                <h3 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.08em] uppercase">
                  {label}
                </h3>
                <ul className="flex flex-col gap-1">
                  {group.map((room) => {
                    const here = room.id === currentRoomId;
                    return (
                      <li key={room.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onPick(room.id);
                          }}
                          className={cn(
                            "hover:bg-nav-active focus-visible:ring-ring flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-3 text-left text-[14.5px] font-semibold focus-visible:ring-2 focus-visible:outline-none",
                            here && "bg-nav-active",
                          )}
                        >
                          {room.name}
                          {here && (
                            <span className="text-muted-foreground flex items-center gap-1 text-xs font-medium">
                              <Check className="size-4" aria-hidden="true" />
                              Tu jest
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
