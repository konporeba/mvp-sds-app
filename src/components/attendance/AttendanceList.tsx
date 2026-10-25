import { Check, CircleAlert, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import MoveActions from "@/components/attendance/MoveActions";
import { useLiveSync } from "@/components/hooks/useLiveSync";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import type {
  AttendanceMark,
  AttendanceStatus,
  AwayInfo,
  ParticipantMove,
  RealtimeConfig,
  WorkshopAttendance,
  WorkshopParticipant,
  WorkshopVisitor,
} from "@/types";

interface Props {
  initial: WorkshopAttendance;
  /** From the page; null falls back to polling. */
  realtime?: RealtimeConfig | null;
  /** The workshop switcher (server-rendered), shown inside the hero. */
  switcher?: ReactNode;
}

const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const NETWORK_ERROR = "Brak połączenia — nie zapisano. Spróbuj ponownie.";

/** Absent beats away beats present beats unmarked (see src/lib/location.ts). */
function stateOf(p: WorkshopParticipant) {
  if (p.mark?.status === "absent") return "absent";
  if (p.away) return "away";
  return p.mark?.status === "present" ? "present" : "unmarked";
}

function initials(p: { firstName: string; lastName: string }) {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toLocaleUpperCase("pl");
}

function awayText(away: AwayInfo) {
  return away.roomKind === "specialist" ? `u specjalisty · ${away.roomName}` : `w: ${away.roomName}`;
}

function subtitle(p: WorkshopParticipant) {
  const state = stateOf(p);
  if (state === "away" && p.away) return { text: awayText(p.away), tone: "text-muted-foreground" };
  if (state === "absent") return { text: "Nieobecny dziś", tone: "text-muted-foreground" };
  if (state === "present" && p.mark)
    return { text: `Obecny · od ${time.format(new Date(p.mark.markedAt))}`, tone: "text-success" };
  return { text: "Do sprawdzenia", tone: "text-warning" };
}

const toggleBase =
  "flex h-11 w-11 items-center justify-center rounded-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

export default function AttendanceList({ initial, realtime = null, switcher }: Props) {
  const [data, setData] = useState(initial);
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  // When the last write finished: a poll that started before it may carry the old state.
  const lastWriteAt = useRef(0);
  const pendingRef = useRef<string[]>([]);

  const { refresh, stale } = useLiveSync<WorkshopAttendance>({
    fetchUrl: `/api/attendance?roomId=${encodeURIComponent(initial.room.id)}`,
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
        visitors: [
          ...fresh.visitors.filter((v) => !pendingRef.current.includes(v.id)),
          ...current.visitors.filter((v) => pendingRef.current.includes(v.id)),
        ],
      }));
    },
    onUnauthorized: () => {
      setExpired(true);
    },
  });

  function setMark(participantId: string, mark: AttendanceMark | null) {
    setData((current) => ({
      ...current,
      participants: current.participants.map((p) => (p.id === participantId ? { ...p, mark } : p)),
    }));
  }

  function setPendingIds(ids: string[]) {
    pendingRef.current = ids;
    setPending(ids);
  }

  // The one place a mark leaves the device; the offline queue (S-06) goes behind it.
  async function send(participant: WorkshopParticipant, status: AttendanceStatus | null) {
    const previous = participant.mark;
    let needsRefresh = false;
    setError(null);
    setPendingIds([...pendingRef.current, participant.id]);
    setMark(participant.id, status ? { status, markedAt: new Date().toISOString() } : null);
    try {
      const response = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId: participant.id, roomId: initial.room.id, status }),
      });
      if (response.status === 401) {
        setExpired(true);
        setMark(participant.id, previous);
        return;
      }
      const body = (await response.json().catch(() => null)) as { mark?: AttendanceMark | null; error?: string } | null;
      if (!response.ok) {
        setMark(participant.id, previous);
        setError(body?.error ?? "Nie udało się zapisać. Spróbuj ponownie.");
        needsRefresh = response.status === 409;
        return;
      }
      setMark(participant.id, body?.mark ?? null);
    } catch {
      setMark(participant.id, previous);
      setError(NETWORK_ERROR);
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => id !== participant.id));
      // After lastWriteAt is set, so the guard in onData does not discard this refresh.
      if (needsRefresh) void refresh();
    }
  }

  // The other place a change leaves the device; the offline queue (S-06) goes behind it too.
  async function sendMove(person: { id: string }, roomId: string | null) {
    const previousAway = data.participants.find((p) => p.id === person.id)?.away ?? null;
    const previousVisitor = data.visitors.find((v) => v.id === person.id) ?? null;
    const room = roomId ? data.rooms.find((r) => r.id === roomId) : undefined;
    const away: AwayInfo | null =
      room && room.id !== initial.room.id
        ? { roomId: room.id, roomName: room.name, roomKind: room.kind, movedAt: new Date().toISOString() }
        : null;
    let needsRefresh = false;
    setError(null);
    setPendingIds([...pendingRef.current, person.id]);
    setAway(person.id, away, null);
    try {
      const response = await fetch("/api/moves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId: person.id, roomId }),
      });
      if (response.status === 401) {
        setExpired(true);
        setAway(person.id, previousAway, previousVisitor);
        return;
      }
      const body = (await response.json().catch(() => null)) as { move?: ParticipantMove; error?: string } | null;
      if (!response.ok) {
        setAway(person.id, previousAway, previousVisitor);
        setError(body?.error ?? "Nie udało się zapisać. Spróbuj ponownie.");
        needsRefresh = response.status === 404 || response.status === 422;
        return;
      }
      // The server's time replaces the optimistic one.
      if (away && body?.move) setAway(person.id, { ...away, movedAt: body.move.movedAt }, null);
    } catch {
      setAway(person.id, previousAway, previousVisitor);
      setError(NETWORK_ERROR);
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => id !== person.id));
      if (needsRefresh) void refresh();
    }
  }

  function setAway(participantId: string, away: AwayInfo | null, visitor: WorkshopVisitor | null) {
    setData((current) => ({
      ...current,
      participants: current.participants.map((p) => (p.id === participantId ? { ...p, away } : p)),
      visitors: [...current.visitors.filter((v) => v.id !== participantId), ...(visitor ? [visitor] : [])],
    }));
  }

  const listed = data.participants.length;
  const states = data.participants.map(stateOf);
  const count = (state: string) => states.filter((s) => s === state).length;
  const present = count("present");
  const absent = count("absent");
  const awayCount = count("away");
  const unmarked = count("unmarked");
  const here = listed - awayCount;
  const filled = here === 0 ? 0 : (CIRCUMFERENCE * present) / here;

  const emptyText =
    data.week === null
      ? "Tydzień rotacji nie jest ustawiony — nie wiadomo, kto jest w tej pracowni."
      : "W tym tygodniu w tej pracowni nie ma żadnej grupy.";

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <section className="bg-hero relative overflow-hidden rounded-3xl p-4 shadow-lg">
        <div className="relative flex items-center gap-4">
          <div className="relative size-20 shrink-0">
            <svg width="80" height="80" viewBox="0 0 80 80" aria-hidden="true" className="-rotate-90">
              <circle cx="40" cy="40" r={RADIUS} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="7" />
              <circle
                cx="40"
                cy="40"
                r={RADIUS}
                fill="none"
                stroke="#fff"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={`${filled.toFixed(1)} ${CIRCUMFERENCE.toFixed(1)}`}
              />
            </svg>
            <div className="font-display absolute inset-0 flex items-center justify-center text-[22px] leading-none font-bold tabular-nums">
              {present}
              <span className="text-[13px] font-semibold opacity-70">/{here}</span>
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-[0.08em] uppercase opacity-75">Obecni w pracowni</span>
            {switcher}
            <div className="flex flex-wrap gap-1.5 text-[11.5px] font-medium">
              <span className="rounded-full bg-white/15 px-2 py-0.5">
                {absent} {plural(absent, "nieobecny", "nieobecnych", "nieobecnych")}
              </span>
              <span className="rounded-full bg-white/15 px-2 py-0.5">{awayCount} u specjalisty</span>
              <span className="rounded-full bg-amber-200/30 px-2 py-0.5">{unmarked} do sprawdzenia</span>
            </div>
          </div>
        </div>
      </section>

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

      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-muted-foreground text-[11px] font-semibold tracking-[0.08em] uppercase">
          Uczestnicy · {listed}
        </h2>
        <span className="text-muted-foreground text-xs">Jest / Brak</span>
      </div>

      {listed === 0 ? (
        <p className="glass text-muted-foreground rounded-3xl p-5 text-sm">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.participants.map((p) => {
            const sub = subtitle(p);
            const busy = pending.includes(p.id);
            const state = stateOf(p);
            const isPresent = p.mark?.status === "present";
            const isAbsent = p.mark?.status === "absent";
            const isAway = state === "away";
            return (
              <li key={p.id} className="glass flex items-center gap-3 rounded-xl py-2 pr-2 pl-2.5">
                <span
                  className={cn(
                    "bg-grad flex size-[38px] shrink-0 items-center justify-center rounded-[12px] text-[13px] font-semibold",
                    (isAbsent || isAway) && "opacity-50",
                  )}
                  aria-hidden="true"
                >
                  {initials(p)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[14.5px] font-semibold">
                    {p.firstName} {p.lastName}
                  </span>
                  <span className={cn("flex items-center gap-1.5 text-xs", sub.tone)}>
                    <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                    {sub.text}
                  </span>
                </span>
                <MoveActions
                  name={`${p.firstName} ${p.lastName}`}
                  mode={state === "absent" ? "none" : isAway ? "return" : "move"}
                  rooms={data.rooms}
                  currentRoomId={p.away?.roomId ?? initial.room.id}
                  disabled={busy}
                  onMove={(roomId) => void sendMove(p, roomId)}
                />
                <div className="bg-muted flex gap-0.5 rounded-[14px] p-[3px]">
                  <button
                    type="button"
                    aria-label={`Obecny: ${p.firstName} ${p.lastName}`}
                    aria-pressed={isPresent}
                    disabled={busy || isAway}
                    onClick={() => void send(p, isPresent ? null : "present")}
                    className={cn(toggleBase, isPresent ? "bg-grad" : "text-muted-foreground")}
                  >
                    <Check className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Nieobecny: ${p.firstName} ${p.lastName}`}
                    aria-pressed={isAbsent}
                    disabled={busy || isAway}
                    onClick={() => void send(p, isAbsent ? null : "absent")}
                    className={cn(toggleBase, isAbsent ? "bg-foreground text-background" : "text-muted-foreground")}
                  >
                    <X className="size-[17px]" strokeWidth={2.25} aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {data.visitors.length > 0 && (
        <>
          <h2 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.08em] uppercase">
            Goście · {data.visitors.length}
          </h2>
          <ul className="flex flex-col gap-2">
            {data.visitors.map((v) => (
              <li key={v.id} className="glass flex items-center gap-3 rounded-xl py-2 pr-2 pl-2.5">
                <span
                  className="bg-grad flex size-[38px] shrink-0 items-center justify-center rounded-[12px] text-[13px] font-semibold"
                  aria-hidden="true"
                >
                  {initials(v)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[14.5px] font-semibold">
                    {v.firstName} {v.lastName}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    W tej pracowni od {time.format(new Date(v.movedAt))}
                  </span>
                </span>
                <MoveActions
                  name={`${v.firstName} ${v.lastName}`}
                  mode="return"
                  rooms={data.rooms}
                  currentRoomId={initial.room.id}
                  disabled={pending.includes(v.id)}
                  onMove={(roomId) => void sendMove(v, roomId)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
