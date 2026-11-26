import type { ActivitySlot, RoomKind } from "@/types";

// The activity hours ("Godziny zajęć") as the screens read them: which slots a weekday has, which
// apply to a room, and what is on now and next. All times are Warsaw wall-clock "HH:MM", so they
// compare as strings.

export const WEEKDAYS = [
  { day: 1, short: "Pn", long: "Poniedziałek" },
  { day: 2, short: "Wt", long: "Wtorek" },
  { day: 3, short: "Śr", long: "Środa" },
  { day: 4, short: "Cz", long: "Czwartek" },
  { day: 5, short: "Pt", long: "Piątek" },
] as const;

export const ALL_WORKSHOPS_LABEL = "Zajęcia w pracowniach";

const warsawClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Warsaw",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const ISO_DAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** The facility's weekday (1 = Monday … 7 = Sunday) and wall-clock time ("HH:MM") at `now`. */
export function facilityClock(now = new Date()) {
  const parts = warsawClock.formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { weekday: ISO_DAY[part("weekday")] ?? 0, time: `${part("hour")}:${part("minute")}` };
}

/** What the slot is called: its own name, else its room's, else the all-workshops label. */
export function slotLabel(slot: Pick<ActivitySlot, "title" | "room">) {
  return slot.title ?? slot.room?.name ?? ALL_WORKSHOPS_LABEL;
}

export function formatRange(slot: Pick<ActivitySlot, "startsAt" | "endsAt">) {
  return `${slot.startsAt}–${slot.endsAt}`;
}

const collator = new Intl.Collator("pl");

function bySchedule(a: ActivitySlot, b: ActivitySlot) {
  return (
    a.startsAt.localeCompare(b.startsAt) ||
    a.endsAt.localeCompare(b.endsAt) ||
    collator.compare(slotLabel(a), slotLabel(b))
  );
}

/** A weekday's slots in time order, without those of archived rooms. */
export function slotsForDay(slots: ActivitySlot[], weekday: number) {
  return slots.filter((s) => s.weekday === weekday && !s.room?.archived).sort(bySchedule);
}

/** A weekday's slots for one room: its own, plus the all-workshops ones when it is a workshop. */
export function slotsForRoom(slots: ActivitySlot[], weekday: number, room: { id: string; kind: RoomKind }) {
  return slotsForDay(slots, weekday).filter(
    (s) => (s.scope === "room" && s.room?.id === room.id) || (s.scope === "workshops" && room.kind === "workshop"),
  );
}

/** What runs at `time` (start included, end not), and what starts next (every slot at that same start). */
export function nowAndNext(daySlots: ActivitySlot[], time: string) {
  const current = daySlots.filter((s) => s.startsAt <= time && time < s.endsAt);
  const upcoming = daySlots.filter((s) => s.startsAt > time);
  const nextStart = upcoming[0]?.startsAt;
  return { current, next: upcoming.filter((s) => s.startsAt === nextStart) };
}

/** A room's place in its day at `time`: on now (until when), next start, or done. */
export function roomStatus(roomSlots: ActivitySlot[], time: string) {
  const { current, next } = nowAndNext(roomSlots, time);
  if (current.length > 0)
    return {
      kind: "now" as const,
      until:
        current
          .map((s) => s.endsAt)
          .sort()
          .at(-1) ?? "",
    };
  if (next.length > 0) return { kind: "next" as const, from: next[0].startsAt };
  return roomSlots.length > 0 ? { kind: "done" as const } : null;
}
