import { describe, expect, it } from "vitest";
import { attendanceForToday, isOlder, locationsForToday } from "@/lib/live-snapshot";
import type { LiveLocations, PickerRoom, WorkshopAttendance } from "@/types";

const workshop: PickerRoom = { id: "w1", name: "Plastyczna", kind: "workshop" };
const psychologist: PickerRoom = { id: "s1", name: "Psycholog", kind: "specialist" };

// 25 Oct 2026, 08:00 in Warsaw (CET from 01:00 UTC that day).
const MORNING = "2026-10-25T07:00:00Z";
const NEXT_MORNING = new Date("2026-10-26T08:00:00Z");

function attendance(asOf: string): WorkshopAttendance {
  return {
    asOf,
    room: { id: workshop.id, name: workshop.name },
    week: 1,
    weekStale: false,
    participants: [
      {
        id: "p1",
        firstName: "Anna",
        lastName: "Nowak",
        groupName: "I A",
        workshop: { id: workshop.id, name: workshop.name },
        mark: { status: "present", markedAt: MORNING },
        away: { roomId: psychologist.id, roomName: psychologist.name, roomKind: "specialist", movedAt: MORNING },
      },
    ],
    visitors: [{ id: "p2", firstName: "Jan", lastName: "Lis", groupName: "II B", movedAt: MORNING }],
    rooms: [psychologist, workshop],
  };
}

function locations(asOf: string): LiveLocations {
  return {
    asOf,
    week: 1,
    weekStale: false,
    rooms: [psychologist, workshop],
    participants: [
      {
        id: "p1",
        firstName: "Anna",
        lastName: "Nowak",
        groupName: "I A",
        status: "present",
        location: { roomId: "s1", roomName: "Psycholog", roomKind: "specialist", moved: true, movedAt: MORNING },
        home: workshop,
      },
    ],
  };
}

describe("isOlder", () => {
  it("tells a copy read earlier than what is shown", () => {
    expect(isOlder({ asOf: "2026-10-25T07:00:00Z" }, { asOf: "2026-10-25T07:00:30Z" })).toBe(true);
    expect(isOlder({ asOf: "2026-10-25T07:00:30Z" }, { asOf: "2026-10-25T07:00:30Z" })).toBe(false);
    expect(isOlder({ asOf: "2026-10-25T07:01:00Z" }, { asOf: "2026-10-25T07:00:30Z" })).toBe(false);
  });
});

describe("attendanceForToday", () => {
  it("leaves today's list as it is", () => {
    const today = attendance(MORNING);
    expect(attendanceForToday(today, new Date("2026-10-25T15:00:00Z"))).toBe(today);
  });

  it("keeps the roster of an earlier day's copy but drops its marks, moves and visitors", () => {
    const result = attendanceForToday(attendance(MORNING), NEXT_MORNING);
    expect(result.participants).toEqual([expect.objectContaining({ id: "p1", mark: null, away: null })]);
    expect(result.visitors).toEqual([]);
    expect(result.rooms).toHaveLength(2);
  });

  it("goes by the Warsaw day, not the UTC one", () => {
    // 23:10 UTC on the 25th is already 00:10 on the 26th in Warsaw: the same day as the morning after.
    const lateCopy = attendance("2026-10-25T23:10:00Z");
    expect(attendanceForToday(lateCopy, new Date("2026-10-26T06:00:00Z"))).toBe(lateCopy);
  });
});

describe("locationsForToday", () => {
  it("puts everyone back in their own workshop, unmarked, for an earlier day's copy", () => {
    const [entry] = locationsForToday(locations(MORNING), NEXT_MORNING).participants;
    expect(entry.status).toBeNull();
    expect(entry.location).toEqual({
      roomId: "w1",
      roomName: "Plastyczna",
      roomKind: "workshop",
      moved: false,
      movedAt: null,
    });
  });

  it("leaves today's overview as it is", () => {
    const today = locations(MORNING);
    expect(locationsForToday(today, new Date("2026-10-25T15:00:00Z"))).toBe(today);
  });
});
