import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Dialog } from "radix-ui";
import EventForm from "@/components/admin/EventForm";

interface Props {
  /** The day picked on the month grid, YYYY-MM-DD. */
  date: string;
  /** "Środa, 28 października", for the dialog's title. */
  dayHeading: string;
  /** A day in the past: nobody is notified. */
  past: boolean;
  /** What was typed in a create that failed; the dialog opens again with it. */
  initial?: Record<string, string>;
  serverError?: string | null;
  /** Open on load: the Pulpit's "+" on a day links here with ?add=1. */
  openOnLoad?: boolean;
}

/**
 * The calendar's "Dodaj wydarzenie": the form opens over the page (a sheet from the bottom on
 * phones), so the day panel stays short. Opens by itself after a failed save and when asked to.
 */
export default function AddEventDialog({ date, dayHeading, past, initial, serverError, openOnLoad }: Props) {
  const [open, setOpen] = useState(Boolean(serverError) || Boolean(openOnLoad));

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="bg-grad focus-visible:ring-ring flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition hover:brightness-105 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none">
        <Plus className="size-[18px]" aria-hidden="true" />
        Dodaj wydarzenie
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px]" />
        <Dialog.Content
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-bottom-8 data-[state=closed]:fade-out-0 sm:data-[state=open]:zoom-in-95 sm:data-[state=open]:slide-in-from-bottom-2 fixed inset-x-0 bottom-0 z-40 flex max-h-[92dvh] flex-col overflow-y-auto rounded-t-3xl border shadow-[0_24px_60px_-20px_rgba(28,42,35,0.55)] focus:outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[520px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl"
          onOpenAutoFocus={(event) => {
            // Start in the title field, not on the close button.
            event.preventDefault();
            document.getElementById("title")?.focus();
          }}
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-1">
            <div className="flex flex-col gap-0.5">
              <Dialog.Title className="font-display text-lg font-bold">Nowe wydarzenie</Dialog.Title>
              <Dialog.Description className="text-muted-foreground text-sm">
                {dayHeading} · {past ? "data w przeszłości, bez powiadomienia" : "pracownicy dostaną e-mail"}
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Zamknij"
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring -mt-1 -mr-1 flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <X className="size-[18px]" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="px-5 pt-3 pb-5">
            <EventForm
              action="/api/admin/calendar"
              submitLabel="Dodaj wydarzenie"
              initial={initial ?? { date }}
              serverError={serverError}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
