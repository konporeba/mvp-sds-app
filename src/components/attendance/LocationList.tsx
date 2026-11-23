import { CircleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AbsenceIcon, absenceText } from "@/components/attendance/AbsenceMenu";
import MoveActions from "@/components/attendance/MoveActions";
import QueueStatus, { QUEUE_NOTICE_DELAY_MS, QueuedBadge } from "@/components/attendance/QueueStatus";
import { useDelayedFlag } from "@/components/hooks/useDelayedFlag";
import { useLiveSync } from "@/components/hooks/useLiveSync";
import { useWriteQueue } from "@/components/hooks/useWriteQueue";
import { isOlder, locationsForToday } from "@/lib/live-snapshot";
import { showToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { LiveLocations, LocationEntry, ParticipantLocation, RealtimeConfig } from "@/types";

interface Props {
  initial: LiveLocations;
  /** The signed-in user; the offline queue sends only their taps. */
  userId: string;
  /** From the page; null falls back to polling. */
  realtime?: RealtimeConfig | null;
}

const ALL = "all";

const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });

const SAVE_ON_DEVICE_FAILED = "Nie udało się zapisać zmiany na tym urządzeniu. Spróbuj ponownie.";

function initials(p: LocationEntry) {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toLocaleUpperCase("pl");
}

function whereText(p: LocationEntry) {
  if (p.status === "absent") return { text: absenceText(p.absenceReason), detail: null };
  if (!p.location.roomName) return { text: "—", detail: null };
  return {
    text: p.location.roomKind === "outside" ? `Poza ŚDS: ${p.location.roomName}` : `Teraz: ${p.location.roomName}`,
    detail:
      p.location.moved && p.location.movedAt ? `przeniesiony o ${time.format(new Date(p.location.movedAt))}` : null,
  };
}

const chipClass =
  "focus-visible:ring-ring flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none";

/** FR-011: everyone active and where they are now, live, with the same move actions as the workshop lists. */
export default function LocationList({ initial, userId, realtime = null }: Props) {
  // The page may come from the service worker's cache, made on an earlier day.
  const [data, setData] = useState(() => locationsForToday(initial));
  const [filter, setFilter] = useState(ALL);
  const [pending, setPending] = useState<string[]>([]);
  const [expired, setExpired] = useState(false);
  // When the last write finished: a refetch that started before it may carry the old state.
  const lastWriteAt = useRef(0);
  const pendingRef = useRef<string[]>([]);
  // Participants with a tap in the offline queue: a refetch must not undo what was just tapped.
  const queuedRef = useRef<string[]>([]);

  const { refresh, stale } = useLiveSync<LiveLocations>({
    fetchUrl: "/api/locations",
    realtime,
    onData: (fresh, startedAt) => {
      if (startedAt < lastWriteAt.current) return;
      setExpired(false);
      const held = [...pendingRef.current, ...queuedRef.current];
      setData((current) => {
        // A cached copy older than the screen would take back moves made since.
        if (isOlder(fresh, current)) return current;
        const today = locationsForToday(fresh);
        return {
          ...today,
          // Rows with a tap not yet at the server keep what the person just tapped.
          participants: today.participants.map((p) =>
            held.includes(p.id) ? (current.participants.find((c) => c.id === p.id) ?? p) : p,
          ),
        };
      });
    },
    onUnauthorized: () => {
      setExpired(true);
    },
  });

  function setLocation(participantId: string, location: ParticipantLocation) {
    setData((current) => ({
      ...current,
      participants: current.participants.map((p) => (p.id === participantId ? { ...p, location } : p)),
    }));
  }

  function setPendingIds(ids: string[]) {
    pendingRef.current = ids;
    setPending(ids);
  }

  const queue = useWriteQueue({ userId, onFlushed: () => void refresh() });
  const queued = queue.pending.map((item) => item.payload.participantId);
  // The rows' "czeka na wysłanie" shows only when a tap has been waiting a while (see QueueStatus).
  const showQueued = useDelayedFlag(queued.length > 0, QUEUE_NOTICE_DELAY_MS);
  useEffect(() => {
    queuedRef.current = queued;
  });

  // The place a move leaves the screen: it goes into the offline queue, which sends it.
  async function sendMove(person: LocationEntry, roomId: string | null) {
    const target = roomId ? data.rooms.find((r) => r.id === roomId) : person.home;
    const moved = roomId !== null && roomId !== person.home?.id;
    setPendingIds([...pendingRef.current, person.id]);
    try {
      const item = await queue.enqueue({
        name: `${person.firstName} ${person.lastName}`,
        summary: roomId ? `Przeniesiono: ${target?.name ?? "—"}` : "Wrócił",
        payload: { kind: "move", participantId: person.id, roomId },
      });
      setLocation(person.id, {
        roomId: target?.id ?? null,
        roomName: target?.name ?? null,
        roomKind: target?.kind ?? null,
        moved,
        movedAt: moved ? item.tappedAt : null,
      });
    } catch {
      showToast({ tone: "error", text: SAVE_ON_DEVICE_FAILED });
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => id !== person.id));
    }
  }

  // Absent people are in no room. A room chip exists only while someone is there.
  const counts = new Map<string, number>();
  for (const p of data.participants) {
    if (p.status !== "absent" && p.location.roomId) {
      counts.set(p.location.roomId, (counts.get(p.location.roomId) ?? 0) + 1);
    }
  }
  const chips = data.rooms.filter((room) => counts.has(room.id));
  const activeFilter = chips.some((room) => room.id === filter) ? filter : ALL;
  const visible =
    activeFilter === ALL
      ? data.participants
      : data.participants.filter((p) => p.status !== "absent" && p.location.roomId === activeFilter);

  return (
    <div className="flex flex-col gap-4">
      {stale && (
        <p
          role="status"
          className="bg-warning-soft text-warning rounded-md border border-current/20 px-3.5 py-3 text-sm font-medium"
        >
          Brak połączenia — dane mogą być nieaktualne.
        </p>
      )}
      <QueueStatus
        pending={queue.pending.length}
        sending={queue.sending}
        durable={queue.durable}
        foreign={queue.foreign.length}
        rejected={queue.rejected}
        onDismiss={(id) => void queue.dismiss(id)}
      />
      {(expired || queue.paused) && (
        <p
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-md border border-current/20 px-3.5 py-3 text-sm font-medium"
        >
          <CircleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
          <span>
            Sesja wygasła.{" "}
            <a href="/auth/signin" className="font-semibold underline underline-offset-2">
              Zaloguj się ponownie
            </a>
          </span>
        </p>
      )}

      {chips.length > 0 && (
        <div
          data-tour="location-filter"
          className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
          role="group"
          aria-label="Filtr pokoi"
        >
          <button
            type="button"
            aria-pressed={activeFilter === ALL}
            onClick={() => {
              setFilter(ALL);
            }}
            className={cn(chipClass, activeFilter === ALL ? "bg-foreground text-background" : "glass")}
          >
            Wszyscy
            <span className="tabular-nums opacity-70">{data.participants.length}</span>
          </button>
          {chips.map((room) => (
            <button
              key={room.id}
              type="button"
              aria-pressed={activeFilter === room.id}
              onClick={() => {
                setFilter(room.id);
              }}
              className={cn(chipClass, activeFilter === room.id ? "bg-foreground text-background" : "glass")}
            >
              {room.name}
              <span className="tabular-nums opacity-70">{counts.get(room.id)}</span>
            </button>
          ))}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="glass text-muted-foreground rounded-3xl p-5 text-sm">
          {data.participants.length === 0 ? "Nie ma jeszcze uczestników." : "Nikogo tu teraz nie ma."}
        </p>
      ) : (
        <ul data-tour="location-list" className="glass flex flex-col rounded-3xl p-2">
          {visible.map((p) => {
            const where = whereText(p);
            return (
              <li key={p.id} className="border-border flex items-center gap-3 border-t px-1 first:border-t-0">
                <a
                  href={`/participants/${p.id}`}
                  className="hover:bg-nav-active focus-visible:ring-ring flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span
                    className={cn(
                      "bg-accent text-accent-foreground flex size-9 shrink-0 items-center justify-center rounded-sm text-xs font-bold",
                      p.status === "absent" && "opacity-50",
                    )}
                    aria-hidden="true"
                  >
                    {initials(p)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14.5px] font-semibold">
                      {p.firstName} {p.lastName}
                    </span>
                    <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                      {p.groupName ? `Grupa ${p.groupName}` : "Bez grupy"}
                      {showQueued && queued.includes(p.id) && <QueuedBadge />}
                    </span>
                    {/* Phones: where the participant is goes under the name, which keeps the row's width. */}
                    <span className="flex flex-wrap items-center gap-x-1 text-[13px] font-semibold sm:hidden">
                      {p.status === "absent" && <AbsenceIcon reason={p.absenceReason} />}
                      {where.text}
                      {where.detail && <span className="text-muted-foreground font-normal"> · {where.detail}</span>}
                    </span>
                  </span>
                  <span className="hidden max-w-[45%] shrink-0 flex-col items-end text-right sm:flex">
                    <span className="flex items-center gap-1 text-sm font-semibold">
                      {p.status === "absent" && <AbsenceIcon reason={p.absenceReason} />}
                      {where.text}
                    </span>
                    {where.detail && <span className="text-muted-foreground text-[11px]">{where.detail}</span>}
                  </span>
                </a>
                <MoveActions
                  name={`${p.firstName} ${p.lastName}`}
                  mode={p.status === "absent" ? "none" : p.location.moved ? "return" : "move"}
                  rooms={data.rooms}
                  currentRoomId={p.location.roomId}
                  disabled={pending.includes(p.id)}
                  onMove={(roomId) => void sendMove(p, roomId)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
