# Monthly attendance totals Implementation Plan

## Overview

The admin sees, for any past or current month, how many days each participant was marked present, and how many absent, grouped by the participant's group. It replaces the hand count behind the monthly report (PRD FR-016, roadmap S-10).

## Current State Analysis

- `attendance_marks` holds one row per participant per Warsaw day: `status` (`present`/`absent`), `room_id`, `marked_at`. The `room_id` is the participant's "own workshop": today it is checked against the group's workshop in the current rotation week; for a late-synced mark of an earlier day (up to 3 days back) any workshop of the group in the plan is accepted, because the database keeps no history of past weeks (`supabase/migrations/20261026090100_offline_attendance.sql`).
- Marks are readable by every authenticated user; there is no aggregate or report anywhere.
- PostgREST returns at most 1000 rows per request; a month of marks (~50 participants × ~22 days) can exceed that, so totals cannot be counted client-side from `select`.
- Admin pages live under `src/pages/admin/`, linked from tiles in `src/pages/admin/index.astro`; services are in `src/lib/services/`, month and date helpers in `src/lib/dates.ts` and `src/lib/rotation.ts` (`facilityToday`).

## Desired End State

`/admin/attendance` shows a table for the chosen month (`?month=YYYY-MM`, default the current Warsaw month): participants grouped by their current group, each with attended days and days marked absent. Previous/next links move between months; future months are not offered. The current month is labelled as running up to today. Verified by pgTAP, unit tests and the smoke test.

### Key Discoveries:

- Count every `present` mark: the stored `room_id` is the participant's own workshop by construction (`AGENTS.md`, "Attendance marks"), so no re-check against the plan is needed or possible for past weeks.
- A late-synced mark counts on the Warsaw day of the tap, which is already the `day` column.
- Lessons: revoke default privileges for anything new (no new table here, so only function grants); amend the plan when implementation deviates.

## What We're NOT Doing

- No print or export (FR-017, nice-to-have).
- No per-workshop breakdown, no unmarked-days column, no totals row for the facility.
- No change to attendance writes, RLS on `attendance_marks`, or the rotation model.
- No historical group membership: rows are grouped by the participant's group today.
- No caching or materialised view.

## Implementation Approach

One SQL function does the aggregation so the 1000-row cap never applies. It is `security invoker` and checks `is_admin()` itself, so the admin-only rule is enforced in the database and not only by the `/admin` route guard. A thin service maps its rows to a typed shape; the Astro page renders them. Month parsing and navigation are pure functions with unit tests.

## Phase 1: Totals function

### Overview

Database function and its tests.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261027130000_monthly_attendance_totals.sql`

**Intent**: Add `public.monthly_attendance_totals(p_month date)` returning one row per participant for the calendar month containing `p_month`: participant id, first and last name, group id and name, `present_days`, `absent_days`. Rows: every active participant (zeros included) plus archived participants who have at least one mark that month. Refuse non-admins.

**Contract**: `security invoker`, `set search_path = ''`, `stable`; raises `42501` for non-admin callers; `revoke execute ... from public, anon`, `grant execute ... to authenticated`. Counts rows of `attendance_marks` whose `day` falls in `[first of month, first of next month)`, by status. Additive only, so it works with the currently deployed code.

#### 2. pgTAP test

**File**: `supabase/tests/database/monthly_attendance_totals.test.sql`

**Intent**: Cover: present and absent counted separately; first and last day of the month in, neighbouring days out; a mark for a day in the previous month does not leak; an active participant without marks appears with zeros; an archived participant appears only when they have marks that month; a late-synced mark counts on its tapped day; a group-less participant is listed; admin succeeds, caregiver and anon are refused.

### Success Criteria:

#### Automated Verification:

- Migration applies: `npx supabase migration up`
- Database tests pass: `npx supabase test db`

#### Manual Verification:

- None.

---

## Phase 2: Service, page and navigation

### Overview

The admin page and everything around it.

### Changes Required:

#### 1. Month helpers

**File**: `src/lib/attendance-months.ts` (+ `src/lib/attendance-months.test.ts`)

**Intent**: Parse and validate the `month` query value (zod, `YYYY-MM`, not after the current Warsaw month, not before the earliest plausible year), default to the current month, and compute previous/next month, a Polish month label, and whether the month is the running one.

**Contract**: pure functions taking the "today" date as an argument; invalid input falls back to the current month.

#### 2. Service

**File**: `src/lib/services/attendance-totals.ts`

**Intent**: Call the RPC and return participants grouped by group name (collated in Polish, a trailing "bez grupy" bucket), each sorted by last then first name.

**Contract**: `getMonthlyTotals(supabase, month): Promise<ServiceResult<MonthlyTotalsGroup[]>>`; types added to `src/types.ts`; failures logged with `logError`.

#### 3. Page and navigation

**Files**: `src/pages/admin/attendance.astro`, `src/pages/admin/index.astro`

**Intent**: Render the table with month heading, prev/next links (no next link in the current month), a "do dziś" note for the running month, and an empty state. Add a "Frekwencja" tile on the admin dashboard.

**Contract**: read-only GET page under `/admin` (route guard already admin-only); no new route in the middleware lists.

#### 4. Smoke and docs

**Files**: `scripts/smoke.mjs`, `README.md`

**Intent**: Smoke: the page renders for the admin, a caregiver is redirected away, a bad `month` value still renders the current month, and the counts for a participant marked present/absent through `/api/attendance` match. README: one paragraph on the report and the counting rule.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Unit tests pass: `npm test`
- Build passes: `npm run build`
- Database tests pass: `npx supabase test db`
- Smoke passes: `npm run smoke`

#### Manual Verification:

- The totals for a real month match the paper record for a few participants.
- The table is readable on a tablet and the month links are easy to tap.

---

## Testing Strategy

### Unit Tests:

- Month parsing: valid, invalid, future, empty; previous/next across a year boundary; running-month detection at the Warsaw date change.

### Integration Tests:

- pgTAP for the function (counting, boundaries, archived rows, authorisation); smoke for the HTTP page and an end-to-end count.

## Performance Considerations

One grouped query over `attendance_marks` for a month; the existing `(day, room_id)` index covers the date range. No caching needed at this scale.

## Migration Notes

Additive function only; safe to deploy before the code.

## References

- PRD FR-016; roadmap S-10 (`context/foundation/roadmap.md`)
- Marks model: `supabase/migrations/20261025140000_create_attendance_marks.sql`, `supabase/migrations/20261026090100_offline_attendance.sql`
- Admin page pattern: `src/pages/admin/index.astro`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Totals function

#### Automated

- [x] 1.1 Migration applies: `npx supabase migration up` — 44f06d9
- [x] 1.2 Database tests pass: `npx supabase test db` — 44f06d9

### Phase 2: Service, page and navigation

#### Automated

- [x] 2.1 Lint passes: `npm run lint` — 5a93b30
- [x] 2.2 Type check passes: `npx astro check` — 5a93b30
- [x] 2.3 Unit tests pass: `npm test` — 5a93b30
- [x] 2.4 Build passes: `npm run build` — 5a93b30
- [x] 2.5 Database tests pass: `npx supabase test db` — 5a93b30
- [x] 2.6 Smoke passes: `npm run smoke` — 5a93b30

#### Manual

- [x] 2.7 Totals for a real month match the paper record for a few participants — 5a93b30
- [x] 2.8 Table readable and month links easy to tap on a tablet — 5a93b30

> Addendum (2.6): all monthly-totals smoke steps pass; the Realtime move-latency step fails on the local stack, as it did before this change.
> Addendum (2.1): the service types the `rpc()` response by hand (`unknown` data cast to rows), as `participants.ts` does, because `overrideTypes` does not accept an array for rpc.
