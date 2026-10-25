import type { AttendanceStatus, AwayInfo, ParticipantLocation, PickerRoom } from "@/types";

// Where a participant is today, in one place so the workshop list and the overview agree. The
// plan (their group's workshop this week) is the default; the newest move today overrides it.
// A move to a room that is not in the active list (archived since) is ignored, so the plan
// applies again.

const collator = new Intl.Collator("pl");

/** One row of today's participant_moves. `id` grows with every insert, so the highest is newest. */
export interface MoveRow {
  id: number;
  participantId: string;
  roomId: string | null;
  movedAt: string;
}

/** Absent beats away beats present beats unmarked. */
export type LocationState = "absent" | "away" | "present" | "unmarked";

export interface ResolvedLocation {
  location: ParticipantLocation;
  /** Set when the participant is in a room other than their own workshop. */
  away: AwayInfo | null;
  state: LocationState;
}

/** The newest move per participant. */
export function newestMoves(moves: MoveRow[]) {
  const newest = new Map<string, MoveRow>();
  for (const move of moves) {
    const current = newest.get(move.participantId);
    if (!current || move.id > current.id) newest.set(move.participantId, move);
  }
  return newest;
}

/** Active rooms for the move picker: specialists first, then workshops, each by Polish name. */
export function pickerRooms(rooms: PickerRoom[]) {
  return [...rooms].sort(
    (a, b) => Number(b.kind === "specialist") - Number(a.kind === "specialist") || collator.compare(a.name, b.name),
  );
}

interface Input {
  /** The participant's own workshop this week (group's cell), or null. */
  homeRoomId: string | null;
  /** The newest move today, if any. */
  move: MoveRow | undefined;
  /** Active rooms by id. */
  rooms: Map<string, PickerRoom>;
  status: AttendanceStatus | null;
}

export function resolveLocation({ homeRoomId, move, rooms, status }: Input): ResolvedLocation {
  const target = move?.roomId ? rooms.get(move.roomId) : undefined;
  const placed = move && target ? { room: target, movedAt: move.movedAt } : null;
  // A move back into their own workshop is just being at home.
  const moved = placed !== null && placed.room.id !== homeRoomId;

  const room = placed ? placed.room : homeRoomId ? (rooms.get(homeRoomId) ?? null) : null;
  const location: ParticipantLocation = {
    roomId: room?.id ?? null,
    roomName: room?.name ?? null,
    roomKind: room?.kind ?? null,
    moved,
    movedAt: moved ? placed.movedAt : null,
  };
  const away: AwayInfo | null =
    moved && room ? { roomId: room.id, roomName: room.name, roomKind: room.kind, movedAt: placed.movedAt } : null;

  const state: LocationState =
    status === "absent" ? "absent" : away ? "away" : status === "present" ? "present" : "unmarked";
  return { location, away, state };
}
