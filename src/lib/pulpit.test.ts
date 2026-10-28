import { describe, expect, it } from "vitest";
import { calendarDays, setupSteps, todayCounts, workshopsToday } from "@/lib/pulpit";
import type { LocationEntry, Rotation } from "@/types";

const art = { id: "r-art", name: "Pracownia Plastyczna", kind: "workshop" as const };
const wood = { id: "r-wood", name: "Pracownia Majsterkowania", kind: "workshop" as const };

const entry = (id: string, patch: Partial<LocationEntry> = {}): LocationEntry => ({
  id,
  firstName: "Jan",
  lastName: id,
  groupName: "1A",
  status: null,
  location: { roomId: art.id, roomName: art.name, roomKind: "workshop", moved: false, movedAt: null },
  home: art,
  ...patch,
});

const participants = [
  entry("a", { status: "present" }),
  entry("b", {
    status: "present",
    location: { roomId: "r-psy", roomName: "Psycholog", roomKind: "specialist", moved: true, movedAt: "x" },
  }),
  entry("c", { status: "absent" }),
  entry("d"),
  entry("e", { home: wood, groupName: "2A" }),
  entry("f", { home: null, groupName: null }),
];

describe("todayCounts", () => {
  it("counts present, absent, unmarked, away and those without a workshop", () => {
    expect(todayCounts(participants)).toEqual({
      total: 6,
      present: 2,
      absent: 1,
      unmarked: 2,
      away: 1,
      withoutWorkshop: 1,
    });
  });
});

describe("workshopsToday", () => {
  const rotation: Rotation = {
    weeks: [1, 2],
    workshops: [
      { roomId: art.id, name: art.name },
      { roomId: wood.id, name: wood.name },
    ],
    cells: [
      { week: 1, roomId: art.id, groupId: "g1" },
      { week: 2, roomId: wood.id, groupId: "g1" },
    ],
    currentWeek: 1,
    since: null,
  };
  const groups = [{ id: "g1", name: "1A" }];
  const caregivers = [
    { workshopRoomId: art.id, name: "Ewa Lis" },
    { workshopRoomId: null, name: "Bez pracowni" },
  ];

  it("gives each plan workshop its group, caregivers and marks for this week", () => {
    expect(workshopsToday(rotation, groups, participants, caregivers)).toEqual([
      {
        roomId: art.id,
        name: art.name,
        groupName: "1A",
        caregivers: ["Ewa Lis"],
        total: 4,
        present: 2,
        absent: 1,
        unmarked: 1,
      },
      {
        roomId: wood.id,
        name: wood.name,
        groupName: null,
        caregivers: [],
        total: 1,
        present: 0,
        absent: 0,
        unmarked: 1,
      },
    ]);
  });

  it("has no groups when the week is not set", () => {
    const rows = workshopsToday({ ...rotation, currentWeek: null }, groups, [], caregivers);
    expect(rows.map((row) => row.groupName)).toEqual([null, null]);
  });
});

describe("calendarDays", () => {
  it("lists working days from today and skips an empty weekend", () => {
    // Thursday 29 October 2026.
    expect(calendarDays("2026-10-29", new Set(), 4)).toEqual(["2026-10-29", "2026-10-30", "2026-11-02", "2026-11-03"]);
  });

  it("keeps a weekend day that has an event, and starts on Monday when today is Sunday", () => {
    expect(calendarDays("2026-10-29", new Set(["2026-10-31"]), 3)).toEqual([
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-02",
    ]);
    expect(calendarDays("2026-11-01", new Set(), 2)).toEqual(["2026-11-02", "2026-11-03"]);
    expect(calendarDays("2026-11-01", new Set(["2026-11-01"]), 1)).toEqual(["2026-11-01", "2026-11-02"]);
  });
});

describe("setupSteps", () => {
  const none: Parameters<typeof setupSteps>[0] = {
    rooms: 0,
    groups: 0,
    rotation: null,
    participants: 0,
    caregivers: 0,
  };

  it("lists the setup in dependency order, nothing done on an empty facility", () => {
    const steps = setupSteps(none);
    expect(steps.map((s) => s.key)).toEqual(["rooms", "groups", "schedule", "participants", "accounts"]);
    expect(steps.every((s) => !s.done)).toBe(true);
  });

  it("ticks each step from the data; the schedule needs workshops and a cell", () => {
    const workshopsOnly = { workshops: [{ roomId: art.id, name: art.name }], cells: [] };
    const filled = { ...workshopsOnly, cells: [{ week: 1, roomId: art.id, groupId: "g1" }] };
    const done = (counts: Partial<typeof none>) =>
      setupSteps({ ...none, ...counts })
        .filter((s) => s.done)
        .map((s) => s.key);

    expect(done({ rooms: 2, groups: 1 })).toEqual(["rooms", "groups"]);
    expect(done({ rotation: workshopsOnly })).toEqual([]);
    expect(done({ rotation: filled })).toEqual(["schedule"]);
    expect(done({ participants: 3, caregivers: 1 })).toEqual(["participants", "accounts"]);
  });
});
