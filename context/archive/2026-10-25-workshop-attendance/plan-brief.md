# Workshop Attendance — Plan Brief

> Full plan: `context/changes/workshop-attendance/plan.md`

## What & Why

This is roadmap S-04 (FR-008, FR-009). Caregivers open their workshop on a tablet or phone, see who is supposed to be there today with a count, and mark each participant present or absent in one tap. It's the first step of the daily flow in the PRD. It also creates the attendance record that live moves (S-05), offline safety (S-06) and monthly totals (S-10) build on.

## Starting Point

S-03 tells us where each participant belongs: their group's workshop in the hand-set rotation week (`workshopFor`, `isWeekStale` in `src/lib/rotation.ts`). `/workshop` is still a placeholder, the admin is redirected away from it, and there is no attendance table. Every write so far is an admin form post. This is the first JSON API and the first write by a caregiver.

## Desired End State

A caregiver lands on `/workshop/<their workshop>` and sees the screen from the design's "Obecność" board:

- a ring showing present / listed, with chips for the absent and the still-to-check counts;
- one row per participant whose group is in that workshop this week, each with a ✓/✗ toggle.

Taps save instantly, without a reload. A switcher opens any other workshop. Other devices' marks show up within about 10 s. If the week wasn't set this week, a warning says the list may be out of date. The admin can open any workshop and mark, and the dashboard flags participants who have no workshop this week.

## Key Decisions Made

| Decision              | Choice                                                                               | Why (1 sentence)                                                                           |
| --------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Which workshops       | Switcher to any active workshop; default is the assigned one                         | Covers two-workshop caregivers and cover days without changing accounts.                   |
| Admin                 | Opens any workshop and marks                                                         | Matches the PRD access table and lets the manager cover for a caregiver.                   |
| States and count      | Present / absent / unmarked; ring is present / listed                                | Exactly the design; "to check" shows who is left, and absent is not the same as forgotten. |
| Stale week            | Show the last set week with a warning                                                | Attendance never stops because of a forgotten click; caregivers know to tell the manager.  |
| Past days             | Today only, for everyone                                                             | No back-dating and no past-week lookups; paper stays the record for corrections.           |
| Interaction           | React island + JSON API, optimistic                                                  | One tap with no reload on a weak connection; S-06 adds its queue behind the same `send()`. |
| Freshness             | Poll every ~10 s while the tab is visible                                            | Close enough to live for cover days, without pulling S-05's realtime work forward.         |
| No workshop this week | Listed nowhere; the admin dashboard warns                                            | Keeps "own workshop" equal to the rotation cell, so S-10's count stays well-defined.       |
| Storage               | One row per participant per day, with room, `marked_by`, `marked_at`; clear = delete | The latest state is all S-10 needs; last write wins.                                       |
| Integrity             | RPC + trigger: today only, room = the group's current-week cell                      | The stored room is the participant's own workshop by construction.                         |

## Scope

**In scope:**

- `attendance_marks` with RLS, the `set_attendance` RPC, the `facility_today()` helper and pgTAP tests.
- The attendance service, `GET`/`POST /api/attendance`, and the middleware 401/403 for the new API.
- `/workshop` (redirect or picker), `/workshop/[roomId]`, the switcher, the island and the polling hook.
- The admin nav item, the dashboard "no workshop" warning, and the staff stale-week warning.
- Smoke steps, the smoke cleanup order, AGENTS.md, and the roadmap notes.

**Out of scope:**

- Moves, "u specjalisty" and "Wrócił" (S-05).
- Realtime (S-05) and offline (S-06).
- Past-day edits.
- Multiple assigned workshops per caregiver.
- A "Bez pracowni" list.
- Totals and printing (S-10, FR-017).
- History of changed marks.
- Search.
- The admin's all-workshops overview (S-05).

## Architecture / Approach

The Astro page `/workshop/[roomId]` renders the header, switcher and warnings. It server-renders `getWorkshopAttendance()`: the room, the week and whether it's stale, the participants whose group's cell this week is this room, and today's marks. That result is passed to the `AttendanceList` React island. The island applies taps optimistically through `send()` → `POST /api/attendance` → `set_attendance` RPC. The RPC writes under RLS (today, own `marked_by`), and a trigger refuses any room other than the participant's current workshop. Every 10 s while the tab is visible, the island polls `GET /api/attendance`, which calls the same read model, and leaves rows with a write in flight untouched.

## Phases at a Glance

| Phase                | What it delivers                                                           | Key risk                                                          |
| -------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1. Database          | Table, today/room rules, RPC, RLS and grants, pgTAP                        | SQL and TS disagreeing on "today" or "this week's room"           |
| 2. Server            | Types, schemas, read model, `/api/attendance`, JSON 401 in the middleware  | First non-admin JSON API: auth must fail closed without redirects |
| 3. Attendance screen | Design screen, switcher/picker, island + polling, admin entry and warnings | A poll undoing a tap that is still in flight                      |
| 4. Smoke and docs    | HTTP coverage, cleanup order, AGENTS.md and roadmap answers                | Cleanup blocked by marks restricting participant deletes          |

**Prerequisites:** S-02 and S-03 are merged. A local stack with a rotation plan and the week set is needed for manual checks.
**Estimated effort:** ~3 sessions across 4 phases.

## Open Risks & Assumptions

- **The rotation changes during the day.** If the admin changes the grid or the week mid-day, open screens refuse marks for moved participants with "Plan zajęć się zmienił — odśwież listę" until the next poll. Their earlier marks keep their room.
- **Simultaneous taps.** Two caregivers tapping the same participant at the same moment: the last write wins. Each sees the other's value only after the next poll.
- **S-06 needs a different "today".** S-06 must relax the today-only rule (a device-recorded day) and decide on conflicts between offline marks. This plan leaves `send()` as that seam.
- **S-10's definition.** S-10 is assumed to count `present` rows per month. Every stored room is the participant's rotation workshop at the moment of marking.

## Success Criteria (Summary)

- A caregiver marks their whole workshop in a couple of taps per person on a phone, with no reloads, and the count matches.
- A second device on the same workshop sees the marks within about 10 s, and a stale or missing week is flagged instead of silently showing the wrong list.
- The database refuses marks outside today or outside the participant's current workshop, for every role, as the pgTAP tests prove.
