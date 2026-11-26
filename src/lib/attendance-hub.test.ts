import { describe, expect, it } from "vitest";
import { remainingToMark, roomCounts } from "@/lib/attendance-hub";
import type { AttendanceStatus, LiveLocations, LocationEntry, PickerRoom } from "@/types";

const art: PickerRoom = { id: "art", name: "Plastyczna", kind: "workshop" };
const cook: PickerRoom = { id: "cook", name: "Kulinarna", kind: "workshop" };
const pool: PickerRoom = { id: "pool", name: "Basen", kind: "outside" };
const psych: PickerRoom = { id: "psych", name: "Psycholog", kind: "specialist" };

function person(id: string, home: PickerRoom | null, status: AttendanceStatus | null, at?: PickerRoom): LocationEntry {
  const room = at ?? home;
  const moved = at !== undefined && at.id !== home?.id;
  return {
    id,
    firstName: id,
    lastName: id,
    groupName: null,
    status,
    location: {
      roomId: room?.id ?? null,
      roomName: room?.name ?? null,
      roomKind: room?.kind ?? null,
      moved,
      movedAt: moved ? "2026-11-26T09:00:00Z" : null,
    },
    home,
  };
}

const data: LiveLocations = {
  asOf: "2026-11-26T10:00:00Z",
  week: 1,
  weekStale: false,
  rooms: [art, cook, pool, psych],
  participants: [
    person("a", art, "present"),
    person("b", art, null),
    person("c", art, "absent"),
    person("d", art, "present", psych),
    person("e", art, "absent", pool),
    person("f", cook, "present", art),
    person("g", cook, null, pool),
    person("h", null, null),
  ],
};

describe("roomCounts", () => {
  it("a workshop counts the plan's people and the visitors moved in", () => {
    expect(roomCounts(data, { id: "art", kind: "workshop" })).toEqual({
      listed: 5,
      present: 1,
      absent: 2,
      away: 1,
      unmarked: 1,
      visitors: 1,
    });
  });

  it("the hall counts everyone, as its screen lists them", () => {
    expect(roomCounts(data, { id: "hall", kind: "general" })).toEqual({
      listed: 8,
      present: 1,
      absent: 2,
      away: 3,
      unmarked: 2,
      visitors: 0,
    });
  });

  it("outside counts everyone moved there, absent or not, and nobody as away", () => {
    expect(roomCounts(data, { id: "pool", kind: "outside" })).toEqual({
      listed: 2,
      present: 0,
      absent: 1,
      away: 0,
      unmarked: 1,
      visitors: 0,
    });
  });
});

describe("remainingToMark", () => {
  const mark = { status: "present", markedAt: "", absenceReason: null };
  it("leaves out the marked, the away and those without a workshop", () => {
    const rows = [
      { id: "1", mark: null, away: null, workshop: { id: "art" } },
      { id: "2", mark, away: null, workshop: { id: "art" } },
      { id: "3", mark: null, away: { roomId: "psych" }, workshop: { id: "art" } },
      { id: "4", mark: null, away: null, workshop: null },
    ];
    expect(remainingToMark(rows).map((r) => r.id)).toEqual(["1"]);
  });
});
