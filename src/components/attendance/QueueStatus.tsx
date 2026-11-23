import { CircleAlert, Clock, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useDelayedFlag } from "@/components/hooks/useDelayedFlag";
import type { QueueItem } from "@/lib/offline-queue";
import { plural } from "@/lib/plural";
import { showToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });

/**
 * Every tap goes through the queue, and a tap with a connection is sent in a moment: the "waiting"
 * notices show only when something has been waiting this long, so they do not flash on every tap.
 */
export const QUEUE_NOTICE_DELAY_MS = 3000;

const noteClass = "flex items-start gap-2 rounded-md border border-current/20 px-3.5 py-3 text-sm font-medium";

interface Props {
  /** Taps waiting to be sent. */
  pending: number;
  sending: boolean;
  /** False where the browser cannot keep the queue across a reload. */
  durable: boolean;
  /** Waiting taps of another user who used this device. */
  foreign: number;
  /** Taps the server refused. */
  rejected: QueueItem[];
  onDismiss: (clientId: string) => void;
}

/** The queue's state for a screen: what is waiting to be sent, what was sent, what was refused. */
export default function QueueStatus({ pending, sending, durable, foreign, rejected, onDismiss }: Props) {
  // A toast once the last waiting tap has been sent.
  const before = useRef(pending);
  useEffect(() => {
    const wasWaiting = before.current > 0;
    before.current = pending;
    if (wasWaiting && pending === 0) showToast({ tone: "success", text: "Wszystko zapisane." });
  }, [pending]);
  const waitingLong = useDelayedFlag(pending > 0, QUEUE_NOTICE_DELAY_MS);

  return (
    <>
      {waitingLong && (
        <p role="status" className={cn(noteClass, "bg-warning-soft text-warning")}>
          <Clock className="mt-px size-4 shrink-0" aria-hidden="true" />
          <span>
            {sending
              ? `Wysyłanie zmian: ${pending}`
              : `${pending} ${plural(pending, "zmiana czeka", "zmiany czekają", "zmian czeka")} na wysłanie — zapisane na tym urządzeniu.`}
            {!durable && " Ta przeglądarka nie zachowa ich po zamknięciu strony."}
          </span>
        </p>
      )}
      {foreign > 0 && (
        <p role="status" className={cn(noteClass, "bg-warning-soft text-warning")}>
          <CircleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
          <span>
            Na tym urządzeniu {plural(foreign, "czeka", "czekają", "czeka")} {foreign}{" "}
            {plural(foreign, "zmiana", "zmiany", "zmian")} innego użytkownika. Zaloguj się na jego konto, żeby je
            wysłać.
          </span>
        </p>
      )}
      {rejected.length > 0 && (
        <section aria-label="Nie zapisano" className="bg-danger-soft text-danger rounded-md border border-current/20">
          <h2 className="px-3.5 pt-3 text-[11px] font-semibold tracking-[0.08em] uppercase">
            Nie zapisano · {rejected.length}
          </h2>
          <ul className="flex flex-col">
            {rejected.map((item) => (
              <li
                key={item.clientId}
                className="flex items-center gap-2 border-t border-current/15 px-3.5 py-2.5 first:border-t-0"
              >
                <span className="flex min-w-0 flex-1 flex-col text-sm">
                  <span className="font-semibold">
                    {item.name} · {item.summary} · {time.format(new Date(item.tappedAt))}
                  </span>
                  <span className="font-medium">{item.reason}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Odrzuć: ${item.name}, ${item.summary}`}
                  onClick={() => {
                    onDismiss(item.clientId);
                  }}
                  className="focus-visible:ring-ring flex h-11 min-w-11 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none"
                >
                  <X className="size-[18px]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Marks a row whose tap has not reached the server yet. */
export function QueuedBadge() {
  return (
    <span className="text-warning inline-flex items-center gap-1 text-xs font-medium">
      <Clock className="size-3.5" aria-hidden="true" />
      <span>czeka na wysłanie</span>
    </span>
  );
}
