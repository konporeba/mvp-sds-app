import type { AttendanceRoomKind, LiveLocations, LocationEntry } from "@/types";

// The Obecność hub (/workshop): today's counts per attendance screen, from the same read model
// as the overview (/api/locations), so the hub needs no API of its own and opens offline. Each
// room counts the people its screen lists (see getWorkshopAttendance): a hall everyone, a
// workshop those the plan puts there, activities outside the facility everyone moved there.

export interface RoomCounts {
  /** People the room's screen lists. */
  listed: number;
  present: number;
  absent: number;
  /** Listed but in another room now (never at activities outside the facility). */
  away: number;
  unmarked: number;
  /** Moved in from another workshop (workshops only). */
  visitors: number;
}

/** As the screens: absent beats away beats present beats unmarked (src/lib/location.ts). */
function stateOf(p: LocationEntry) {
  if (p.status === "absent") return "absent";
  if (p.location.moved) return "away";
  return p.status === "present" ? "present" : "unmarked";
}

function tally(listed: LocationEntry[], countAway: boolean): RoomCounts {
  const counts: RoomCounts = { listed: listed.length, present: 0, absent: 0, away: 0, unmarked: 0, visitors: 0 };
  for (const p of listed) {
    const state = stateOf(p);
    // Outside, everyone listed was moved there: from there they are not away.
    if (state === "away" && !countAway) counts[p.status === "present" ? "present" : "unmarked"]++;
    else counts[state]++;
  }
  return counts;
}

export function roomCounts(data: LiveLocations, room: { id: string; kind: AttendanceRoomKind }): RoomCounts {
  const { participants } = data;
  if (room.kind === "general") return tally(participants, true);
  if (room.kind === "outside") {
    return tally(
      participants.filter((p) => p.location.moved && p.location.roomId === room.id),
      false,
    );
  }
  const counts = tally(
    participants.filter((p) => p.home?.id === room.id),
    true,
  );
  counts.visitors = participants.filter(
    (p) => p.location.moved && p.location.roomId === room.id && p.status !== "absent",
  ).length;
  return counts;
}

/** People to mark present with "Pozostali obecni": unmarked, not away, and with a workshop to store the mark in. */
export function remainingToMark<T extends { mark: { status: string } | null; away: unknown; workshop: unknown }>(
  participants: T[],
) {
  return participants.filter((p) => p.mark === null && !p.away && p.workshop !== null);
}
