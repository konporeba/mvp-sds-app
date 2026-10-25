import { CircleAlert } from "lucide-react";
import { useRef, useState } from "react";
import MoveActions from "@/components/attendance/MoveActions";
import { useLiveSync } from "@/components/hooks/useLiveSync";
import { cn } from "@/lib/utils";
import type { LiveLocations, LocationEntry, ParticipantLocation, ParticipantMove, RealtimeConfig } from "@/types";

interface Props {
  initial: LiveLocations;
  /** From the page; null falls back to polling. */
  realtime?: RealtimeConfig | null;
}

const ALL = "all";

const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });

const NETWORK_ERROR = "Brak połączenia — nie zapisano. Spróbuj ponownie.";

function initials(p: LocationEntry) {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toLocaleUpperCase("pl");
}

function whereText(p: LocationEntry) {
  if (p.status === "absent") return { text: "Nieobecny dziś", detail: null };
  if (!p.location.roomName) return { text: "—", detail: null };
  return {
    text: `Teraz: ${p.location.roomName}`,
    detail:
      p.location.moved && p.location.movedAt ? `przeniesiony o ${time.format(new Date(p.location.movedAt))}` : null,
  };
}

const chipClass =
  "focus-visible:ring-ring flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none";

/** FR-011: everyone active and where they are now, live, with the same move actions as the workshop lists. */
export default function LocationList({ initial, realtime = null }: Props) {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState(ALL);
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  // When the last write finished: a refetch that started before it may carry the old state.
  const lastWriteAt = useRef(0);
  const pendingRef = useRef<string[]>([]);

  const { refresh, stale } = useLiveSync<LiveLocations>({
    fetchUrl: "/api/locations",
    realtime,
    onData: (fresh, startedAt) => {
      if (startedAt < lastWriteAt.current) return;
      setExpired(false);
      setData((current) => ({
        ...fresh,
        // Rows with a write in flight keep what the person just tapped.
        participants: fresh.participants.map((p) =>
          pendingRef.current.includes(p.id) ? (current.participants.find((c) => c.id === p.id) ?? p) : p,
        ),
      }));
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

  // The place a move leaves the device; the offline queue (S-06) goes behind it.
  async function sendMove(person: LocationEntry, roomId: string | null) {
    const previous = person.location;
    const target = roomId ? data.rooms.find((r) => r.id === roomId) : person.home;
    const moved = roomId !== null && roomId !== person.home?.id;
    const optimistic: ParticipantLocation = {
      roomId: target?.id ?? null,
      roomName: target?.name ?? null,
      roomKind: target?.kind ?? null,
      moved,
      movedAt: moved ? new Date().toISOString() : null,
    };
    let needsRefresh = false;
    setError(null);
    setPendingIds([...pendingRef.current, person.id]);
    setLocation(person.id, optimistic);
    try {
      const response = await fetch("/api/moves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId: person.id, roomId }),
      });
      if (response.status === 401) {
        setExpired(true);
        setLocation(person.id, previous);
        return;
      }
      const body = (await response.json().catch(() => null)) as { move?: ParticipantMove; error?: string } | null;
      if (!response.ok) {
        setLocation(person.id, previous);
        setError(body?.error ?? "Nie udało się zapisać. Spróbuj ponownie.");
        needsRefresh = response.status === 404 || response.status === 422;
        return;
      }
      // The server's time replaces the optimistic one.
      if (moved && body?.move) setLocation(person.id, { ...optimistic, movedAt: body.move.movedAt });
    } catch {
      setLocation(person.id, previous);
      setError(NETWORK_ERROR);
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => id !== person.id));
      if (needsRefresh) void refresh();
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
    <div className="flex max-w-3xl flex-col gap-4">
      {stale && (
        <p
          role="status"
          className="bg-warning-soft text-warning rounded-md border border-current/20 px-3.5 py-3 text-sm font-medium"
        >
          Brak połączenia — dane mogą być nieaktualne.
        </p>
      )}
      {expired && (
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
      {error && (
        <p
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-md border border-current/20 px-3.5 py-3 text-sm font-medium"
        >
          <CircleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {chips.length > 0 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filtr pokoi">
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
        <ul className="glass flex flex-col rounded-3xl p-2">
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
                    <span className="text-muted-foreground text-xs">
                      {p.groupName ? `Grupa ${p.groupName}` : "Bez grupy"}
                    </span>
                  </span>
                  <span className="flex flex-col items-end text-right">
                    <span className="text-sm font-semibold">{where.text}</span>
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
