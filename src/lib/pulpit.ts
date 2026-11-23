import { addDays } from "@/lib/calendar";
import type { CaregiverAccount, LocationEntry, ParticipantGroup, Rotation } from "@/types";

// The admin's Pulpit: today's attendance across the facility and per workshop, counted from the
// live locations (the same data the overview screen shows).

export interface TodayCounts {
  /** Active participants. */
  total: number;
  present: number;
  absent: number;
  /** Have a workshop this week but no mark yet. */
  unmarked: number;
  /** Present and moved out of their own workshop (a specialist, another room or outside the facility). */
  away: number;
  /** No workshop this week (no group, or the group has no cell), so nobody can mark them. */
  withoutWorkshop: number;
}

export function todayCounts(participants: LocationEntry[]): TodayCounts {
  return {
    total: participants.length,
    present: participants.filter((p) => p.status === "present").length,
    absent: participants.filter((p) => p.status === "absent").length,
    unmarked: participants.filter((p) => p.status === null && p.home !== null).length,
    away: participants.filter((p) => p.status === "present" && p.location.moved).length,
    withoutWorkshop: participants.filter((p) => p.home === null).length,
  };
}

export interface WorkshopToday {
  roomId: string;
  name: string;
  /** The group the plan puts here this week; null for an empty cell or no week. */
  groupName: string | null;
  caregivers: string[];
  /** Participants whose own workshop this is this week. */
  total: number;
  present: number;
  absent: number;
  unmarked: number;
}

/** One row per plan workshop, in plan order. */
export function workshopsToday(
  rotation: Rotation,
  groups: ParticipantGroup[],
  participants: LocationEntry[],
  caregivers: (Pick<CaregiverAccount, "workshopRoomId"> & { name: string })[],
): WorkshopToday[] {
  const week = rotation.currentWeek;
  return rotation.workshops.map(({ roomId, name }) => {
    const cell = week === null ? undefined : rotation.cells.find((c) => c.week === week && c.roomId === roomId);
    const own = participants.filter((p) => p.home?.id === roomId);
    return {
      roomId,
      name,
      groupName: cell ? (groups.find((g) => g.id === cell.groupId)?.name ?? null) : null,
      caregivers: caregivers.filter((c) => c.workshopRoomId === roomId).map((c) => c.name),
      total: own.length,
      present: own.filter((p) => p.status === "present").length,
      absent: own.filter((p) => p.status === "absent").length,
      unmarked: own.filter((p) => p.status === null).length,
    };
  });
}

/**
 * The days the Pulpit's calendar column lists: `count` working days from today (today included
 * when it is one), plus any Saturday or Sunday in that span that has an event.
 */
export function calendarDays(today: string, eventDates: Set<string>, count: number) {
  const days: string[] = [];
  let working = 0;
  for (let date = today; working < count; date = addDays(date, 1)) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    if (!weekend) working++;
    if (!weekend || eventDates.has(date)) days.push(date);
  }
  return days;
}

export interface SetupStep {
  key: "rooms" | "groups" | "schedule" | "participants" | "accounts";
  label: string;
  hint: string;
  href: string;
  done: boolean;
}

/**
 * "Pierwsze kroki" on the admin's Pulpit: setting up the facility in the order things depend on.
 * Each step is done once the data exists; the schedule needs workshops in the rotation and a cell.
 */
export function setupSteps(counts: {
  rooms: number;
  groups: number;
  rotation: Pick<Rotation, "workshops" | "cells"> | null;
  participants: number;
  caregivers: number;
}): SetupStep[] {
  return [
    {
      key: "rooms",
      label: "Dodaj pracownie",
      hint: "Pracownie i pokoje specjalistów, do których chodzą uczestnicy.",
      href: "/admin/rooms",
      done: counts.rooms > 0,
    },
    {
      key: "groups",
      label: "Utwórz grupy",
      hint: "Grupy przechodzą razem przez pracownie, np. 1A, 1B.",
      href: "/admin/groups",
      done: counts.groups > 0,
    },
    {
      key: "schedule",
      label: "Ułóż plan zajęć",
      hint: "Która grupa jest w której pracowni w każdym tygodniu rotacji.",
      href: "/admin/schedule",
      done: (counts.rotation?.workshops.length ?? 0) > 0 && (counts.rotation?.cells.length ?? 0) > 0,
    },
    {
      key: "participants",
      label: "Dodaj uczestników",
      hint: "Imię, nazwisko, grupa oraz daty decyzji i oceny planu.",
      href: "/admin/participants",
      done: counts.participants > 0,
    },
    {
      key: "accounts",
      label: "Załóż konta opiekunów",
      hint: "Hasło trafi na e-mail opiekuna; przypisz mu pracownię.",
      href: "/admin/accounts",
      done: counts.caregivers > 0,
    },
  ];
}
