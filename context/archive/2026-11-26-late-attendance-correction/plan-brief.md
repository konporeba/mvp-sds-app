# Late attendance correction — Plan Brief

> Full plan: `context/changes/late-attendance-correction/plan.md`

## What & Why

Some days the admin (the manager) cannot run the attendance check, so it has to be filled in or fixed one or more days later. The app only lets anyone mark today, plus a 3-day window for taps that were queued offline on the day itself. There is no way to go back to a day nobody checked.

## Starting Point

Marks are one row per participant per day, written only by the security-definer functions `set_attendance` and `set_attendance_at`; the later tap wins. Frekwencja (`/admin/attendance`) shows the monthly totals per participant. The hall UI already has the ✕ absence-type menu and "Pozostali obecni".

## Desired End State

Frekwencja shows a Mon–Fri calendar for the month that flags days with gaps ("nie sprawdzono" or "N do sprawdzenia"). Each day opens `/admin/attendance/day?date=…`, a list of every participant grouped by group. For any weekday from the 1st of the previous month to today, the admin can mark ✓ or ✕ with a type, clear a mark, or mark everyone remaining as present. Older days open read-only. The totals pick up the corrections.

## Key Decisions Made

| Decision                | Choice                                                                          | Why                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| How far back            | Weekdays from the 1st of the previous Warsaw month to today                     | Covers fixes before the monthly report without reopening months already reported                                                  |
| Who                     | Admin only                                                                      | She owns the report and the paper record; caregivers keep today plus the 3-day offline window                                     |
| Offline                 | Online only, no queue, not cached                                               | A correction is deliberate desk work; a clear error is better than a silent queue. The one documented exception to the queue rule |
| Workshop stored         | Computed by the database from that day's rotation week (fallback: current week) | The client can't send a wrong room; totals don't depend on it                                                                     |
| Ordering vs queued taps | `marked_at = now()`                                                             | The correction beats any older queued tap that arrives later                                                                      |
| Gap hints               | SQL-aggregated per weekday                                                      | A month of marks is above PostgREST's 1000-row cap                                                                                |
| Archived participants   | Shown read-only when marked that day, never editable                            | The existing trigger rule stays                                                                                                   |

## Scope

**In scope:**

- `admin_set_attendance()`, plus the readers `attendance_day()` and `attendance_month_days()` and the helpers `rotation_week_on()` and `workshop_on()`, with pgTAP tests.
- Service, zod schema, `GET`/`POST /api/admin/attendance`, date helpers, smoke steps.
- Day screen (React island reusing `AbsenceMenu` and `MarkRemaining`), the month grid on Frekwencja, and the AGENTS.md rule updates.

**Out of scope:**

- Caregiver corrections and a wider offline window.
- Past-day moves.
- Rotation-anchor history.
- Public-holiday calendar.
- Tour steps.
- Changes to the totals function.

## Architecture / Approach

The database owns every rule: admin check, window, weekday, and room resolution. The writer is security definer and the readers are security invoker, both admin-gated. A thin service and one JSON endpoint sit on top. The Astro page server-renders the day and hands it to the island, which POSTs and replaces its state with what the server sends back. `current_rotation_week()` becomes `rotation_week_on(today)`, an equivalent and expand-safe change.

## Phases at a Glance

| Phase                    | What it delivers                            | Key risk                                    |
| ------------------------ | ------------------------------------------- | ------------------------------------------- |
| 1. Database              | New functions + pgTAP                       | Week math for days before the anchor Monday |
| 2. Service, API, helpers | Typed access, endpoint, date helpers, smoke | TS window drifting from the SQL window      |
| 3. Screens and docs      | Day screen, month grid, AGENTS.md           | Fitting the 5-column grid at 360px          |

**Prerequisites:** local Supabase stack running; activity-hours migration (20261126120000) applied.
**Estimated effort:** ~2–3 sessions.

## Open Risks & Assumptions

- After the admin corrects the rotation week, the workshop stored for earlier days may be wrong (re-anchoring rewrites past weeks). This is accepted because totals count by participant.
- Holidays appear as "nie sprawdzono"; we assume she ignores them.
- An admin clear followed by an older queued tap (within 3 days) brings the mark back, the same as a caregiver's clear today.

## Success Criteria (Summary)

- She can open any unchecked weekday from this or last month, mark everyone present in one go, fix the absentees, and see the month totals update.
- Caregivers cannot reach the screen or the endpoint, and the database refuses them too.
- Offline, a correction fails visibly and nothing is lost silently.
