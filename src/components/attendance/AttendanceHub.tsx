import { ChevronRight, CircleAlert, ClipboardCheck, Coffee, MapPin, Shapes } from "lucide-react";
import { useState } from "react";
import DayPlan from "@/components/attendance/DayPlan";
import { useFacilityClock } from "@/components/hooks/useFacilityClock";
import { useLiveSync } from "@/components/hooks/useLiveSync";
import { formatRange, roomStatus, slotsForRoom } from "@/lib/activity-hours";
import { roomCounts, type RoomCounts } from "@/lib/attendance-hub";
import { isOlder, locationsForToday } from "@/lib/live-snapshot";
import { plural } from "@/lib/plural";
import { primaryButton } from "@/lib/ui";
import { cn } from "@/lib/utils";
import type { ActivitySlot, AttendanceRoomKind, LiveLocations, RealtimeConfig } from "@/types";

interface HubRoom {
  id: string;
  name: string;
  kind: AttendanceRoomKind;
}

interface Props {
  initial: LiveLocations;
  /** Active rooms with an attendance screen, in listAttendanceRooms order. */
  rooms: HubRoom[];
  /** The signed-in caregiver's own workshop, pinned first; null for the admin. */
  ownWorkshopId: string | null;
  /** The week's activity hours, for "Plan dnia" and each room's hours today. */
  hours: ActivitySlot[];
  isAdmin: boolean;
  /** From the page; null falls back to polling. */
  realtime?: RealtimeConfig | null;
}

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const rowLink =
  "hover:bg-nav-active focus-visible:ring-ring flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 transition-colors focus-visible:ring-2 focus-visible:outline-none";

function workshopSummary(c: RoomCounts) {
  if (c.listed === 0 && c.visitors === 0) return [{ text: "Nikogo w tym tygodniu", attention: false }];
  return [
    { text: `${c.present} ${plural(c.present, "obecny", "obecnych", "obecnych")}`, attention: false },
    c.away > 0 && { text: `${c.away} ${plural(c.away, "przeniesiony", "przeniesionych", "przeniesionych")}` },
    c.visitors > 0 && { text: `${c.visitors} ${plural(c.visitors, "gość", "gości", "gości")}` },
    c.unmarked > 0 && { text: `${c.unmarked} do sprawdzenia`, attention: true },
  ].filter((part): part is { text: string; attention: boolean } => Boolean(part));
}

function outsideSummary(c: RoomCounts) {
  if (c.listed === 0) return [{ text: "Nikogo dziś", attention: false }];
  return [
    { text: `${c.listed} ${plural(c.listed, "osoba", "osoby", "osób")}`, attention: false },
    c.unmarked > 0 && { text: `${c.unmarked} do sprawdzenia`, attention: true },
  ].filter((part): part is { text: string; attention: boolean } => Boolean(part));
}

function RoomIcon({ kind }: { kind: AttendanceRoomKind }) {
  const Icon = kind === "general" ? Coffee : kind === "outside" ? MapPin : Shapes;
  return (
    <span className="bg-accent text-accent-foreground flex size-9 shrink-0 items-center justify-center rounded-sm">
      <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

/**
 * The Obecność tab: the day's check in the general hall on top, then every workshop and activity
 * outside the facility with live counts, to open one and verify who is there. Read-only: marks
 * and moves are made on the room screens. Refetches /api/locations like the overview.
 */
export default function AttendanceHub({ initial, rooms, ownWorkshopId, hours, isAdmin, realtime = null }: Props) {
  // The page may come from the service worker's cache, made on an earlier day.
  const [data, setData] = useState(() => locationsForToday(initial));
  const [expired, setExpired] = useState(false);

  const { stale } = useLiveSync<LiveLocations>({
    fetchUrl: "/api/locations",
    realtime,
    onData: (fresh) => {
      setExpired(false);
      setData((current) => (isOlder(fresh, current) ? current : locationsForToday(fresh)));
    },
    onUnauthorized: () => {
      setExpired(true);
    },
  });

  const clock = useFacilityClock(initial.asOf);
  const todayFor = (room: HubRoom) => slotsForRoom(hours, clock.weekday, room);

  /** A room row's time: running now (until when) or the next start today. */
  function timeBadge(room: HubRoom) {
    const status = roomStatus(todayFor(room), clock.time);
    if (status?.kind === "now")
      return (
        <span className="bg-accent text-accent-foreground shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums">
          do {status.until}
        </span>
      );
    if (status?.kind === "next")
      return (
        <span className="border-input text-muted-foreground shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums">
          od {status.from}
        </span>
      );
    return null;
  }

  const halls = rooms.filter((r) => r.kind === "general");
  const workshops = rooms
    .filter((r) => r.kind === "workshop")
    .sort((a, b) => Number(b.id === ownWorkshopId) - Number(a.id === ownWorkshopId));
  const outside = rooms.filter((r) => r.kind === "outside");

  function roomList(list: HubRoom[], label: string, tour?: string) {
    if (list.length === 0) return null;
    return (
      <section className="flex flex-col gap-2">
        <h2 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.08em] uppercase">{label}</h2>
        <ul className="glass flex flex-col rounded-3xl p-2" data-tour={tour}>
          {list.map((room) => {
            const counts = roomCounts(data, room);
            const parts = room.kind === "outside" ? outsideSummary(counts) : workshopSummary(counts);
            const own = room.id === ownWorkshopId;
            return (
              <li key={room.id} className="border-border border-t first:border-t-0">
                <a href={`/workshop/${room.id}`} className={rowLink}>
                  <RoomIcon kind={room.kind} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[14.5px] font-semibold">{room.name}</span>
                      {own && (
                        <span className="bg-accent text-accent-foreground shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold">
                          Twoja
                        </span>
                      )}
                    </span>
                    <span className="text-muted-foreground flex flex-wrap gap-x-1.5 text-xs">
                      {parts.map((part, i) => (
                        <span key={part.text} className={cn(part.attention && "text-warning font-semibold")}>
                          {i > 0 && <span aria-hidden="true">· </span>}
                          {part.text}
                        </span>
                      ))}
                    </span>
                  </span>
                  {timeBadge(room)}
                  <ChevronRight className="text-muted-foreground size-[18px] shrink-0" aria-hidden="true" />
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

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

      <DayPlan slots={hours} clock={clock} isAdmin={isAdmin} />

      {halls.map((hall) => {
        const c = roomCounts(data, hall);
        const hallHours = todayFor(hall);
        const here = c.listed - c.away;
        const filled = here === 0 ? 0 : (CIRCUMFERENCE * c.present) / here;
        const done = c.unmarked === 0 && c.listed > 0;
        return (
          <section
            key={hall.id}
            data-tour="attendance-check"
            aria-label={`Sprawdzenie obecności: ${hall.name}`}
            className="glass relative rounded-3xl p-4"
          >
            <div className="flex items-center gap-3 sm:gap-4">
              {/* The ring stays white on a green disc, as on the room screens. */}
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
                  {c.present}
                  <span className="text-[13px] font-semibold opacity-70">/{here}</span>
                </div>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-muted-foreground text-[11px] font-semibold tracking-[0.08em] uppercase">
                  Sprawdzenie obecności
                </span>
                <span className="font-display truncate text-lg leading-tight font-bold">{hall.name}</span>
                <span className={cn("text-[13px] font-medium", done ? "text-success" : "text-warning font-semibold")}>
                  {done ? "Wszyscy sprawdzeni" : `${c.unmarked} do sprawdzenia`}
                </span>
                {hallHours.length > 0 && (
                  <span className="text-muted-foreground text-xs tabular-nums">
                    Dziś {hallHours.map(formatRange).join(" · ")}
                  </span>
                )}
              </div>
              {/* Where the rooms below have an arrow: the one way into the hall's list, styled as the
                  app's primary button. On a phone the label wraps under the icon. */}
              <a
                href={`/workshop/${hall.id}`}
                className={cn(
                  primaryButton,
                  "shrink-0 flex-col gap-1 px-3 py-2 text-center text-[13px] leading-tight sm:flex-row sm:gap-2 sm:px-5 sm:text-[15px]",
                )}
              >
                <ClipboardCheck className="size-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
                <span className="max-sm:w-[4.75rem]">Sprawdź obecność</span>
              </a>
            </div>
            <dl className="border-border mt-4 grid grid-cols-3 gap-2 border-t pt-3.5">
              {[
                { value: c.absent, label: plural(c.absent, "nieobecny", "nieobecni", "nieobecnych") },
                { value: c.away, label: plural(c.away, "przeniesiony", "przeniesieni", "przeniesionych") },
                { value: c.listed, label: "na liście" },
              ].map(({ value, label }) => (
                <div key={label} className="flex min-w-0 flex-col-reverse gap-1">
                  <dt className="text-muted-foreground truncate text-[11.5px] font-medium">{label}</dt>
                  <dd className="font-display text-xl leading-none font-bold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}

      {roomList(workshops, "Pracownie", "workshop-list")}
      {roomList(outside, "Zajęcia poza ŚDS")}

      {rooms.length === 0 && (
        <p className="glass text-muted-foreground rounded-3xl p-5 text-sm">Nie ma jeszcze żadnej pracowni.</p>
      )}
    </div>
  );
}
