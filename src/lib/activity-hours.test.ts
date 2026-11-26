import { describe, expect, it } from "vitest";
import {
  facilityClock,
  formatRange,
  nowAndNext,
  roomStatus,
  slotLabel,
  slotsForDay,
  slotsForRoom,
} from "@/lib/activity-hours";
import type { ActivitySlot } from "@/types";

const hall = { id: "hall", name: "Sala Ogólna", kind: "general" as const, archived: false };
const art = { id: "art", name: "Pracownia Plastyczna", kind: "workshop" as const, archived: false };
const old = { id: "old", name: "Stara", kind: "workshop" as const, archived: true };

let next = 0;
function slot(weekday: number, startsAt: string, endsAt: string, extra: Partial<ActivitySlot> = {}): ActivitySlot {
  next++;
  return { id: String(next), weekday, startsAt, endsAt, scope: "workshops", room: null, title: null, ...extra };
}

const monday = [
  slot(1, "12:00", "12:30", { scope: "facility", title: "Obiad" }),
  slot(1, "08:00", "09:00", { scope: "room", room: hall }),
  slot(1, "09:00", "12:00"),
  slot(1, "10:00", "11:00", { scope: "room", room: art, title: "Ceramika" }),
  slot(1, "09:00", "10:00", { scope: "room", room: old }),
  slot(2, "09:00", "13:00"),
];

describe("facilityClock", () => {
  it("reads the weekday and time in Warsaw", () => {
    // 2026-11-26 is a Thursday; 07:30 UTC is 08:30 in Warsaw (CET).
    expect(facilityClock(new Date("2026-11-26T07:30:00Z"))).toEqual({ weekday: 4, time: "08:30" });
    // Late Sunday evening UTC is already Monday in Warsaw.
    expect(facilityClock(new Date("2026-11-29T23:15:00Z"))).toEqual({ weekday: 1, time: "00:15" });
  });
});

describe("labels", () => {
  it("names a slot by its title, then its room, then all workshops", () => {
    expect(slotLabel(monday[0])).toBe("Obiad");
    expect(slotLabel(monday[1])).toBe("Sala Ogólna");
    expect(slotLabel(monday[2])).toBe("Zajęcia w pracowniach");
    expect(formatRange(monday[0])).toBe("12:00–12:30");
  });
});

describe("slotsForDay", () => {
  it("lists one weekday in time order, without archived rooms", () => {
    expect(slotsForDay(monday, 1).map((s) => `${s.startsAt} ${slotLabel(s)}`)).toEqual([
      "08:00 Sala Ogólna",
      "09:00 Zajęcia w pracowniach",
      "10:00 Ceramika",
      "12:00 Obiad",
    ]);
  });
});

describe("slotsForRoom", () => {
  it("gives a workshop its own slots and the all-workshops ones", () => {
    expect(slotsForRoom(monday, 1, { id: "art", kind: "workshop" }).map(formatRange)).toEqual([
      "09:00–12:00",
      "10:00–11:00",
    ]);
  });
  it("gives the hall only its own slots", () => {
    expect(slotsForRoom(monday, 1, { id: "hall", kind: "general" }).map(formatRange)).toEqual(["08:00–09:00"]);
  });
});

describe("nowAndNext", () => {
  const day = slotsForDay(monday, 1);
  it("finds what runs now and what starts next", () => {
    const { current, next } = nowAndNext(day, "10:30");
    expect(current.map(slotLabel)).toEqual(["Zajęcia w pracowniach", "Ceramika"]);
    expect(next.map(slotLabel)).toEqual(["Obiad"]);
  });
  it("counts the start but not the end", () => {
    expect(nowAndNext(day, "09:00").current.map(slotLabel)).toEqual(["Zajęcia w pracowniach"]);
    expect(nowAndNext(day, "12:30").current).toEqual([]);
  });
});

describe("roomStatus", () => {
  const room = slotsForRoom(monday, 1, { id: "art", kind: "workshop" });
  it("tells now, next and done", () => {
    expect(roomStatus(room, "08:15")).toEqual({ kind: "next", from: "09:00" });
    expect(roomStatus(room, "10:15")).toEqual({ kind: "now", until: "12:00" });
    expect(roomStatus(room, "15:00")).toEqual({ kind: "done" });
    expect(roomStatus([], "10:00")).toBeNull();
  });
});
