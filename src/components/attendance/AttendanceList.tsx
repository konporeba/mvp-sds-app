import { Check, CircleAlert, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useLiveSync } from "@/components/hooks/useLiveSync";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import type {
  AttendanceMark,
  AttendanceStatus,
  RealtimeConfig,
  WorkshopAttendance,
  WorkshopParticipant,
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

function initials(p: WorkshopParticipant) {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toLocaleUpperCase("pl");
}

function subtitle(mark: AttendanceMark | null) {
  if (!mark) return { text: "Do sprawdzenia", tone: "text-warning" };
  if (mark.status === "present")
    return { text: `Obecny · od ${time.format(new Date(mark.markedAt))}`, tone: "text-success" };
  return { text: "Nieobecny dziś", tone: "text-muted-foreground" };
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
    let stale = false;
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
        stale = response.status === 409;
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
      if (stale) void refresh();
    }
  }

  const listed = data.participants.length;
  const present = data.participants.filter((p) => p.mark?.status === "present").length;
  const absent = data.participants.filter((p) => p.mark?.status === "absent").length;
  const unmarked = listed - present - absent;
  const filled = listed === 0 ? 0 : (CIRCUMFERENCE * present) / listed;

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
              <span className="text-[13px] font-semibold opacity-70">/{listed}</span>
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-[0.08em] uppercase opacity-75">Obecni w pracowni</span>
            {switcher}
            <div className="flex flex-wrap gap-1.5 text-[11.5px] font-medium">
              <span className="rounded-full bg-white/15 px-2 py-0.5">
                {absent} {plural(absent, "nieobecny", "nieobecnych", "nieobecnych")}
              </span>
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
            const sub = subtitle(p.mark);
            const busy = pending.includes(p.id);
            const isPresent = p.mark?.status === "present";
            const isAbsent = p.mark?.status === "absent";
            return (
              <li key={p.id} className="glass flex items-center gap-3 rounded-xl py-2 pr-2 pl-2.5">
                <span
                  className={cn(
                    "bg-grad flex size-[38px] shrink-0 items-center justify-center rounded-[12px] text-[13px] font-semibold",
                    isAbsent && "opacity-50",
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
                <div className="bg-muted flex gap-0.5 rounded-[14px] p-[3px]">
                  <button
                    type="button"
                    aria-label={`Obecny: ${p.firstName} ${p.lastName}`}
                    aria-pressed={isPresent}
                    disabled={busy}
                    onClick={() => void send(p, isPresent ? null : "present")}
                    className={cn(toggleBase, isPresent ? "bg-grad" : "text-muted-foreground")}
                  >
                    <Check className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Nieobecny: ${p.firstName} ${p.lastName}`}
                    aria-pressed={isAbsent}
                    disabled={busy}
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
    </div>
  );
}
