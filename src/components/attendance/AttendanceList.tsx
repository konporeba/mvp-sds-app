import { Check, ChevronDown, CircleAlert, Clock } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import AbsenceMenu, { ABSENCE_STYLES, AbsenceIcon, absenceText } from "@/components/attendance/AbsenceMenu";
import MarkRemaining from "@/components/attendance/MarkRemaining";
import MoveActions from "@/components/attendance/MoveActions";
import QueueStatus, { QUEUE_NOTICE_DELAY_MS, QueuedBadge } from "@/components/attendance/QueueStatus";
import { useDelayedFlag } from "@/components/hooks/useDelayedFlag";
import { useFacilityClock } from "@/components/hooks/useFacilityClock";
import { useLiveSync } from "@/components/hooks/useLiveSync";
import { useWriteQueue } from "@/components/hooks/useWriteQueue";
import { formatRange, nowAndNext, slotsForRoom } from "@/lib/activity-hours";
import { remainingToMark } from "@/lib/attendance-hub";
import { attendanceForToday, isOlder } from "@/lib/live-snapshot";
import { plural } from "@/lib/plural";
import { showToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type {
  AbsenceReason,
  ActivitySlot,
  AttendanceMark,
  AttendanceStatus,
  AwayInfo,
  RealtimeConfig,
  WorkshopAttendance,
  WorkshopParticipant,
  WorkshopVisitor,
} from "@/types";

interface Props {
  initial: WorkshopAttendance;
  /** The signed-in user; the offline queue sends only their taps. */
  userId: string;
  /** From the page; null falls back to polling. */
  realtime?: RealtimeConfig | null;
  /** The activity hours that apply to this room (any weekday); today's show in the summary. */
  hours?: ActivitySlot[];
  /** The workshop switcher (server-rendered), shown inside the hero. */
  switcher?: ReactNode;
}

const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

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
  if (away.roomKind === "specialist") return `u specjalisty · ${away.roomName}`;
  if (away.roomKind === "outside") return `poza ŚDS · ${away.roomName}`;
  return `w: ${away.roomName}`;
}

function statusText(p: WorkshopParticipant) {
  const state = stateOf(p);
  if (state === "away" && p.away) return { text: awayText(p.away), tone: "text-muted-foreground" };
  if (state === "absent") {
    const reason = p.mark?.absenceReason;
    return { text: absenceText(reason), tone: reason ? ABSENCE_STYLES[reason].tone : "text-muted-foreground" };
  }
  // Only whether they came today counts; the time of the tap is left out (marks are often entered late).
  if (state === "present") return { text: "Obecny", tone: "text-success" };
  return { text: "Do sprawdzenia", tone: "text-warning" };
}

/**
 * In a hall or outside the facility, where people from every workshop are listed together, the
 * status also names the participant's own workshop.
 */
function subtitle(p: WorkshopParticipant, mixed: boolean) {
  const sub = statusText(p);
  if (!mixed || p.away) return sub;
  if (!p.workshop) return { text: "Brak pracowni w tym tygodniu", tone: "text-muted-foreground" };
  return { ...sub, text: `${sub.text} · ${p.workshop.name}` };
}

const SAVE_ON_DEVICE_FAILED = "Nie udało się zapisać zmiany na tym urządzeniu. Spróbuj ponownie.";

const toggleBase =
  "flex h-11 w-11 items-center justify-center rounded-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

export default function AttendanceList({ initial, userId, realtime = null, switcher, hours = [] }: Props) {
  // The page may come from the service worker's cache, made on an earlier day.
  const [data, setData] = useState(() => attendanceForToday(initial));
  const hall = initial.room.kind === "general";
  const clock = useFacilityClock(initial.asOf);
  const todayHours = slotsForRoom(hours, clock.weekday, {
    id: initial.room.id,
    kind: initial.room.kind ?? "workshop",
  });
  const runningNow = nowAndNext(todayHours, clock.time).current;
  // Activities outside the facility: everyone moved here today; marks go to their own workshops.
  const outside = initial.room.kind === "outside";
  const mixed = hall || outside;
  /** Where a participant's mark is stored and where a move counts as being at home: their own workshop. */
  const homeOf = (p: WorkshopParticipant) => (mixed ? (p.workshop?.id ?? null) : initial.room.id);
  const [pending, setPending] = useState<string[]>([]);
  const [expired, setExpired] = useState(false);
  // When the last write finished: a poll that started before it may carry the old state.
  const lastWriteAt = useRef(0);
  const pendingRef = useRef<string[]>([]);
  // Participants with a tap in the offline queue: a refetch must not undo what was just tapped.
  const queuedRef = useRef<string[]>([]);

  const { refresh, stale } = useLiveSync<WorkshopAttendance>({
    fetchUrl: `/api/attendance?roomId=${encodeURIComponent(initial.room.id)}`,
    realtime,
    onData: (fresh, startedAt) => {
      if (startedAt < lastWriteAt.current) return;
      setExpired(false);
      const held = [...pendingRef.current, ...queuedRef.current];
      setData((current) => {
        // A cached copy older than the screen would take back what others have marked since.
        if (isOlder(fresh, current)) return current;
        const today = attendanceForToday(fresh);
        return {
          ...today,
          // Rows with a tap not yet at the server keep what the person just tapped.
          participants: today.participants.map((p) =>
            held.includes(p.id) ? (current.participants.find((c) => c.id === p.id) ?? p) : p,
          ),
          visitors: [
            ...today.visitors.filter((v) => !held.includes(v.id)),
            ...current.visitors.filter((v) => held.includes(v.id)),
          ],
        };
      });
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

  const queue = useWriteQueue({ userId, onFlushed: () => void refresh() });
  const queued = queue.pending.map((item) => item.payload.participantId);
  // The rows' "czeka na wysłanie" shows only when a tap has been waiting a while (see QueueStatus).
  const showQueued = useDelayedFlag(queued.length > 0, QUEUE_NOTICE_DELAY_MS);
  useEffect(() => {
    queuedRef.current = queued;
  });

  // The one place a mark leaves the screen: it goes into the offline queue, which sends it.
  // An absence always carries its type.
  async function send(
    participant: WorkshopParticipant,
    status: AttendanceStatus | null,
    absenceReason: AbsenceReason | null = null,
  ) {
    const roomId = homeOf(participant);
    if (!roomId) return;
    const reason = status === "absent" ? absenceReason : null;
    setPendingIds([...pendingRef.current, participant.id]);
    try {
      const item = await queue.enqueue({
        name: `${participant.firstName} ${participant.lastName}`,
        summary: status === "present" ? "Obecny" : status === "absent" ? absenceText(reason) : "Oznaczenie usunięte",
        payload: { kind: "mark", participantId: participant.id, roomId, status, absenceReason: reason },
      });
      setMark(participant.id, status ? { status, markedAt: item.tappedAt, absenceReason: reason } : null);
    } catch {
      showToast({ tone: "error", text: SAVE_ON_DEVICE_FAILED });
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => id !== participant.id));
    }
  }

  // The other thing that leaves the screen through the queue. `homeRoomId` is the person's own workshop.
  async function sendMove(
    person: { id: string; firstName: string; lastName: string },
    roomId: string | null,
    homeRoomId: string | null,
  ) {
    const room = roomId ? data.rooms.find((r) => r.id === roomId) : undefined;
    setPendingIds([...pendingRef.current, person.id]);
    try {
      const item = await queue.enqueue({
        name: `${person.firstName} ${person.lastName}`,
        summary: room ? `Przeniesiono: ${room.name}` : "Wrócił",
        payload: { kind: "move", participantId: person.id, roomId },
      });
      const away: AwayInfo | null =
        room && room.id !== homeRoomId
          ? { roomId: room.id, roomName: room.name, roomKind: room.kind, movedAt: item.tappedAt }
          : null;
      setAway(person.id, away, null);
    } catch {
      showToast({ tone: "error", text: SAVE_ON_DEVICE_FAILED });
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => id !== person.id));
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

  const emptyText = hall
    ? "Nie ma jeszcze żadnych uczestników."
    : outside
      ? "Nikt nie jest dziś na tych zajęciach. Przenieś tu uczestników przyciskiem „Przenieś” w ich pracowni albo w zakładce Uczestnicy."
      : data.week === null
        ? "Tydzień rotacji nie jest ustawiony — nie wiadomo, kto jest w tej pracowni."
        : "W tym tygodniu w tej pracowni nie ma żadnej grupy.";

  const toCheck = data.participants.filter((p) => stateOf(p) === "unmarked");
  const inWorkshop = data.participants.filter((p) => stateOf(p) === "present" || stateOf(p) === "away");
  const absentToday = data.participants.filter((p) => stateOf(p) === "absent");
  const remaining = hall ? remainingToMark(data.participants) : [];

  // "Pozostali obecni" in the hall: every tap is stored on the device first, then sent in one run.
  async function sendRemaining() {
    const targets = remainingToMark(data.participants).filter((p) => !pendingRef.current.includes(p.id));
    if (targets.length === 0) return;
    const ids = targets.map((p) => p.id);
    setPendingIds([...pendingRef.current, ...ids]);
    try {
      const items = await queue.enqueueMany(
        targets.map((p) => ({
          name: `${p.firstName} ${p.lastName}`,
          summary: "Obecny",
          payload: {
            kind: "mark" as const,
            participantId: p.id,
            roomId: homeOf(p) ?? "",
            status: "present" as const,
            absenceReason: null,
          },
        })),
      );
      const tappedAt = new Map(items.map((item) => [item.payload.participantId, item.tappedAt]));
      setData((current) => ({
        ...current,
        participants: current.participants.map((p) => {
          const at = tappedAt.get(p.id);
          return at ? { ...p, mark: { status: "present", markedAt: at, absenceReason: null } } : p;
        }),
      }));
      if (items.length < targets.length) showToast({ tone: "error", text: SAVE_ON_DEVICE_FAILED });
    } catch {
      showToast({ tone: "error", text: SAVE_ON_DEVICE_FAILED });
    } finally {
      lastWriteAt.current = Date.now();
      setPendingIds(pendingRef.current.filter((id) => !ids.includes(id)));
    }
  }

  function sectionHeader(title: string, hint = false) {
    return (
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-muted-foreground text-[11px] font-semibold tracking-[0.08em] uppercase">{title}</h2>
        {hint && <span className="text-muted-foreground text-xs">Jest / Brak</span>}
      </div>
    );
  }

  function renderRow(p: WorkshopParticipant) {
    const sub = subtitle(p, mixed);
    const busy = pending.includes(p.id);
    const home = homeOf(p);
    const state = stateOf(p);
    const isPresent = p.mark?.status === "present";
    const isAbsent = p.mark?.status === "absent";
    const isAway = state === "away";
    return (
      <li
        key={p.id}
        data-tour="attendance-row"
        className="glass flex items-center gap-2 rounded-xl py-2 pr-2 pl-2.5 sm:gap-3"
      >
        <span
          className={cn(
            // Decorative: hidden on the narrowest phones, where the name and status need the room.
            "bg-grad flex size-[38px] shrink-0 items-center justify-center rounded-[12px] text-[13px] font-semibold max-[389px]:hidden",
            (isAbsent || isAway) && "opacity-50",
          )}
          aria-hidden="true"
        >
          {initials(p)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-2 text-[14.5px] leading-snug font-semibold break-words">
            {p.firstName} {p.lastName}
          </span>
          <span className={cn("flex min-w-0 items-center gap-1.5 text-xs", sub.tone)}>
            {isAbsent && p.mark?.absenceReason ? (
              <AbsenceIcon reason={p.mark.absenceReason} className="-mx-0.5 size-3" />
            ) : (
              <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
            )}
            <span className="truncate">{sub.text}</span>
            {showQueued && queued.includes(p.id) && <QueuedBadge />}
          </span>
        </span>
        <MoveActions
          name={`${p.firstName} ${p.lastName}`}
          // Outside, everyone listed was moved here: they can only come back.
          mode={outside ? "return" : state === "absent" ? "none" : isAway ? "return" : "move"}
          rooms={data.rooms}
          currentRoomId={p.away?.roomId ?? home}
          disabled={busy}
          onMove={(roomId) => void sendMove(p, roomId, home)}
        />
        <div data-tour="attendance-toggles" className="bg-muted flex gap-0.5 rounded-[14px] p-[3px]">
          <button
            type="button"
            aria-label={`Obecny: ${p.firstName} ${p.lastName}`}
            aria-pressed={isPresent}
            disabled={busy || isAway || !home}
            onClick={() => void send(p, isPresent ? null : "present")}
            className={cn(toggleBase, isPresent ? "bg-grad" : "text-muted-foreground")}
          >
            <Check className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
          </button>
          <AbsenceMenu
            name={`${p.firstName} ${p.lastName}`}
            current={isAbsent ? (p.mark?.absenceReason ?? null) : undefined}
            disabled={busy || isAway || !home}
            onPick={(reason) => void send(p, reason ? "absent" : null, reason)}
            className={cn(
              toggleBase,
              isAbsent ? "bg-foreground text-background" : "text-muted-foreground",
              "data-[state=open]:ring-ring data-[state=open]:ring-2",
            )}
          />
        </div>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Not overflow-hidden: the workshop switcher's list opens past the card's edge. */}
      <section data-tour="workshop-summary" className="glass relative z-10 rounded-3xl p-4">
        <div className="relative flex items-center gap-4">
          {/* The ring stays white on a green disc, like the calendar's tile for today. */}
          <div className="bg-hero relative size-20 shrink-0 rounded-full shadow-md">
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
            <span className="text-muted-foreground text-[11px] font-semibold tracking-[0.08em] uppercase">
              {outside ? "Obecni poza ŚDS" : hall ? "Obecni na zajęciach" : "Obecni w pracowni"}
            </span>
            {switcher}
          </div>
        </div>
        {todayHours.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Godziny zajęć dziś">
            <Clock className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
            <span className="text-muted-foreground mr-0.5 text-xs font-semibold">Dziś</span>
            {todayHours.map((slot) => {
              const now = runningNow.includes(slot);
              return (
                <span
                  key={slot.id}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                    now ? "border-primary bg-accent text-accent-foreground" : "border-input text-muted-foreground",
                  )}
                >
                  {slot.title ? `${slot.title} ` : ""}
                  {formatRange(slot)}
                  {now && <span className="sr-only"> (teraz)</span>}
                </span>
              );
            })}
          </div>
        )}
        <dl className="border-border mt-4 grid grid-cols-3 gap-2 border-t pt-3.5">
          {[
            { value: absent, label: plural(absent, "nieobecny", "nieobecni", "nieobecnych") },
            // Outside, nobody listed is away: the third figure is how many went.
            outside
              ? { value: listed, label: "na liście" }
              : { value: awayCount, label: plural(awayCount, "przeniesiony", "przeniesieni", "przeniesionych") },
            { value: unmarked, label: "do sprawdzenia", attention: unmarked > 0 },
          ].map(({ value, label, attention }) => (
            <div key={label} className="flex min-w-0 flex-col-reverse gap-1">
              <dt className="text-muted-foreground truncate text-[11.5px] font-medium">{label}</dt>
              <dd
                className={cn("font-display text-xl leading-none font-bold tabular-nums", attention && "text-warning")}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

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

      {hall && (
        <div className="flex justify-end">
          <MarkRemaining
            count={remaining.length}
            disabled={pending.length > 0}
            onConfirm={() => void sendRemaining()}
          />
        </div>
      )}

      {listed === 0 ? (
        <>
          {sectionHeader(`Uczestnicy · ${listed}`)}
          <p className="glass text-muted-foreground rounded-3xl p-5 text-sm">{emptyText}</p>
        </>
      ) : mixed ? (
        <>
          {sectionHeader(`Uczestnicy · ${listed}`, true)}
          <ul className="flex flex-col gap-2">{data.participants.map(renderRow)}</ul>
        </>
      ) : (
        // A workshop is checked again after the hall: who still needs a mark first, then who is
        // here (and who went elsewhere), the day's absences folded away.
        <>
          {toCheck.length > 0 && (
            <>
              {sectionHeader(`Do sprawdzenia · ${toCheck.length}`, true)}
              <ul className="flex flex-col gap-2">{toCheck.map(renderRow)}</ul>
            </>
          )}
          {inWorkshop.length > 0 && (
            <>
              {sectionHeader(`W pracowni · ${inWorkshop.length}`, toCheck.length === 0)}
              <ul className="flex flex-col gap-2">{inWorkshop.map(renderRow)}</ul>
            </>
          )}
          {absentToday.length > 0 && (
            <details className="group flex flex-col gap-2">
              <summary className="text-muted-foreground focus-visible:ring-ring flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-sm px-1 text-[11px] font-semibold tracking-[0.08em] uppercase focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                Nieobecni dziś · {absentToday.length}
              </summary>
              <ul className="mt-2 flex flex-col gap-2">{absentToday.map(renderRow)}</ul>
            </details>
          )}
        </>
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
                  <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    W tej pracowni od {time.format(new Date(v.movedAt))}
                    {showQueued && queued.includes(v.id) && <QueuedBadge />}
                  </span>
                </span>
                <MoveActions
                  name={`${v.firstName} ${v.lastName}`}
                  mode="return"
                  rooms={data.rooms}
                  currentRoomId={initial.room.id}
                  disabled={pending.includes(v.id)}
                  onMove={(roomId) => void sendMove(v, roomId, null)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
