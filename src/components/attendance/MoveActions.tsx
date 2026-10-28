import { ArrowRightLeft, Undo2 } from "lucide-react";
import { useState } from "react";
import MovePicker from "@/components/attendance/MovePicker";
import { cn } from "@/lib/utils";
import type { PickerRoom } from "@/types";

interface Props {
  /** Full name, for the accessible labels and the picker title. */
  name: string;
  /** "move" offers Przenieś; "return" offers Wrócił (they are away or visiting); "none" shows nothing. */
  mode: "move" | "return" | "none";
  rooms: PickerRoom[];
  currentRoomId: string | null;
  disabled?: boolean;
  /** A room id to move there, or null to bring the participant back to the plan. */
  onMove: (roomId: string | null) => void;
}

const actionClass =
  "text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-11 min-w-11 shrink-0 justify-center items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60";

/** The row control for moving a participant: Przenieś opens the room sheet, Wrócił returns them in one tap. */
export default function MoveActions({ name, mode, rooms, currentRoomId, disabled = false, onMove }: Props) {
  const [open, setOpen] = useState(false);
  if (mode === "none") return null;

  if (mode === "return") {
    return (
      <button
        type="button"
        aria-label={`Wrócił: ${name}`}
        disabled={disabled}
        onClick={() => {
          onMove(null);
        }}
        className={cn(actionClass, "text-foreground")}
      >
        <Undo2 className="size-4" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">Wrócił</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label={`Przenieś: ${name}`}
        data-tour="move"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
        }}
        className={actionClass}
      >
        <ArrowRightLeft className="size-4" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">Przenieś</span>
      </button>
      <MovePicker
        open={open}
        onOpenChange={setOpen}
        name={name}
        rooms={rooms}
        currentRoomId={currentRoomId}
        onPick={(roomId) => {
          setOpen(false);
          onMove(roomId);
        }}
      />
    </>
  );
}
