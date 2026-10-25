import { describe, expect, it } from "vitest";
import { newestMoves, pickerRooms, resolveLocation, type MoveRow } from "@/lib/location";
import type { PickerRoom } from "@/types";

const workshop: PickerRoom = { id: "w1", name: "Plastyczna", kind: "workshop" };
const other: PickerRoom = { id: "w2", name: "Kulinarna", kind: "workshop" };
const psychologist: PickerRoom = { id: "s1", name: "Psycholog", kind: "specialist" };
const rooms = new Map([workshop, other, psychologist].map((room) => [room.id, room]));

function move(id: number, roomId: string | null, participantId = "p1"): MoveRow {
  return { id, participantId, roomId, movedAt: `2026-10-25T08:0${id}:00Z` };
}

describe("newestMoves", () => {
  it("keeps the latest tap per participant, whatever the order", () => {
    const newest = newestMoves([move(3, "s1"), move(1, null), move(2, "w2"), move(4, "s1", "p2")]);
    expect(newest.get("p1")?.id).toBe(3);
    expect(newest.get("p2")?.id).toBe(4);
  });

  it("lets a later tap win over a higher id (the earlier tap synced last)", () => {
    const early = { ...move(9, "s1"), movedAt: "2026-10-25T08:00:00Z" };
    const late = { ...move(5, "w2"), movedAt: "2026-10-25T09:00:00Z" };
    expect(newestMoves([late, early]).get("p1")?.id).toBe(5);
    expect(newestMoves([early, late]).get("p1")?.id).toBe(5);
  });

  it("falls back to the higher id when two moves were tapped at the same time", () => {
    const a = { ...move(2, "s1"), movedAt: "2026-10-25T08:00:00Z" };
    const b = { ...move(3, null), movedAt: "2026-10-25T08:00:00Z" };
    expect(newestMoves([b, a]).get("p1")?.id).toBe(3);
  });
});

describe("pickerRooms", () => {
  it("lists specialists first, then workshops, each by Polish name", () => {
    const sorted = pickerRooms([workshop, { id: "s2", name: "Łazienka", kind: "specialist" }, psychologist, other]);
    expect(sorted.map((room) => room.name)).toEqual(["Łazienka", "Psycholog", "Kulinarna", "Plastyczna"]);
  });
});

describe("resolveLocation", () => {
  const at = (overrides: Partial<Parameters<typeof resolveLocation>[0]>) =>
    resolveLocation({ homeRoomId: "w1", move: undefined, rooms, status: null, ...overrides });

  it("puts a participant with no move in their own workshop", () => {
    const { location, away, state } = at({});
    expect(location).toMatchObject({ roomId: "w1", roomName: "Plastyczna", moved: false, movedAt: null });
    expect(away).toBeNull();
    expect(state).toBe("unmarked");
  });

  it("follows the newest move to a specialist", () => {
    const { location, away, state } = at({ move: move(1, "s1"), status: "present" });
    expect(location).toMatchObject({ roomId: "s1", roomKind: "specialist", moved: true });
    expect(away).toMatchObject({ roomId: "s1", roomName: "Psycholog", roomKind: "specialist" });
    expect(state).toBe("away");
  });

  it("returns to the plan on a move with no room", () => {
    const { location, away } = at({ move: move(2, null) });
    expect(location).toMatchObject({ roomId: "w1", moved: false });
    expect(away).toBeNull();
  });

  it("treats a move to their own workshop as being at home", () => {
    const { location, away, state } = at({ move: move(1, "w1"), status: "present" });
    expect(location.moved).toBe(false);
    expect(away).toBeNull();
    expect(state).toBe("present");
  });

  it("ignores a move to a room that is no longer active", () => {
    const { location, away } = at({ move: move(1, "gone") });
    expect(location).toMatchObject({ roomId: "w1", moved: false });
    expect(away).toBeNull();
  });

  it("lets absent beat away, away beat present, and present beat unmarked", () => {
    expect(at({ move: move(1, "s1"), status: "absent" }).state).toBe("absent");
    expect(at({ move: move(1, "s1"), status: "present" }).state).toBe("away");
    expect(at({ status: "present" }).state).toBe("present");
    expect(at({}).state).toBe("unmarked");
  });

  it("has no location without a workshop or a move, and a visiting one with a move", () => {
    expect(at({ homeRoomId: null }).location).toMatchObject({ roomId: null, roomName: null, moved: false });
    const visiting = at({ homeRoomId: null, move: move(1, "w2") });
    expect(visiting.location).toMatchObject({ roomId: "w2", moved: true });
    expect(visiting.away).toMatchObject({ roomId: "w2" });
  });
});
