import { facilityToday } from "@/lib/rotation";
import type { LiveLocations, WorkshopAttendance } from "@/types";

// The live screens can be handed an old copy of their list: the service worker answers from its
// cache when the network fails, and opens the page itself from the cache offline. These helpers
// keep such a copy from passing for today's state.

/** True when `fresh` was read before what the screen already shows (a cached copy): keep the screen. */
export function isOlder(fresh: { asOf: string }, shown: { asOf: string }) {
  return Date.parse(fresh.asOf) < Date.parse(shown.asOf);
}

/** True when the copy was read on an earlier Warsaw day than `now`. */
function fromEarlierDay(data: { asOf: string }, now: Date) {
  return facilityToday(new Date(data.asOf)) < facilityToday(now);
}

/** A copy from an earlier day keeps its roster, but that day's marks and moves are not today's. */
export function attendanceForToday(data: WorkshopAttendance, now = new Date()): WorkshopAttendance {
  if (!fromEarlierDay(data, now)) return data;
  return {
    ...data,
    participants: data.participants.map((p) => ({ ...p, mark: null, away: null })),
    visitors: [],
  };
}

/** As attendanceForToday: everyone back in their own workshop, unmarked. */
export function locationsForToday(data: LiveLocations, now = new Date()): LiveLocations {
  if (!fromEarlierDay(data, now)) return data;
  return {
    ...data,
    participants: data.participants.map((p) => ({
      ...p,
      status: null,
      location: {
        roomId: p.home?.id ?? null,
        roomName: p.home?.name ?? null,
        roomKind: p.home?.kind ?? null,
        moved: false,
        movedAt: null,
      },
    })),
  };
}
