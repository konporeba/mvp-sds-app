# Monthly attendance totals — Plan Brief

> Full plan: `context/changes/monthly-attendance-totals/plan.md`

## What & Why

The admin sees each participant's attended days (and days marked absent) for a chosen month, replacing the hand count behind the monthly report (FR-016).

## Starting Point

`attendance_marks` already stores one mark per participant per day with the room it was made in, readable by everyone. No aggregate or report exists, and PostgREST's 1000-row cap rules out counting in the browser.

## Desired End State

`/admin/attendance?month=YYYY-MM` lists participants grouped by group with present and absent day counts, month navigation, and a "to today" label for the running month.

## Key Decisions Made

| Decision    | Choice                                                                | Why                                                                                 |
| ----------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| What counts | Every `present` mark                                                  | Stored room is the own workshop by construction; no plan history exists to re-check |
| Rows        | Active participants (zeros included) + archived with marks that month | Complete report, past months stay accurate                                          |
| Columns     | Present days and absent days                                          | Lets the manager reconcile with paper                                               |
| Aggregation | SQL function, invoker rights, checks `is_admin()`                     | Avoids the 1000-row cap; admin-only enforced in the database                        |
| Grouping    | By the participant's current group                                    | No group history stored                                                             |

## Scope

**In scope:** the function, the page, month navigation, dashboard tile, tests, README note.

**Out of scope:** print/export, per-workshop breakdown, unmarked-days column, group history.

## Architecture / Approach

`monthly_attendance_totals(date)` → `getMonthlyTotals` service → `/admin/attendance` page; month parsing in pure, unit-tested helpers.

## Phases at a Glance

| Phase                        | What it delivers             | Key risk                        |
| ---------------------------- | ---------------------------- | ------------------------------- |
| 1. Totals function           | Migration + pgTAP            | Month and Warsaw-day boundaries |
| 2. Service, page, navigation | Page, helpers, smoke, README | Totals not matching paper       |

**Prerequisites:** S-04 (done). **Estimated effort:** ~2 sessions.

## Open Risks & Assumptions

- A late-synced past-day mark may carry another week's workshop of the same group; it is counted.
- Grouping uses today's group, so a participant who changed group shows under the new one for old months.

## Success Criteria (Summary)

- Counts match the marks for every month, including boundaries.
- Only the admin can read the report.
