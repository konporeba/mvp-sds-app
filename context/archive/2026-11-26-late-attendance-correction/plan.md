# Late attendance correction Implementation Plan

## Overview

The admin (the manager) sometimes cannot run the day's check and needs to fill in or fix attendance one or several days later. This change adds an admin-only correction screen for any weekday of the current and the previous Warsaw month: she opens a day from Frekwencja, sees every participant with that day's mark, and marks present / absent (with a type) / clears, or marks everyone still unmarked present in one go. The month view shows which days still have gaps.

Decisions taken with the user (recommendations accepted as given, no further questioning):

- **Window**: weekdays from the first day of the previous Warsaw month up to today, inclusive. Older days are viewable, never editable.
- **Who**: admin only. Caregivers keep today plus the 3-day offline queue window.
- **Online only**: corrections go straight to the server, not through the offline queue; a failure shows an error and nothing is saved on the device.
- **Pozostali obecni** is offered on the day screen, as in the hall.
- **Gap hints** on the month view.

## Current State Analysis

- Marks are one row per participant per Warsaw day in `attendance_marks` (`status`, `absence_reason`, `room_id`, `marked_by`, `marked_at`), written only through `set_attendance()` (today) and `set_attendance_at()` (a queued tap, today or up to 3 days back, later tap wins), both security definer and gated by `require_staff()` (`supabase/migrations/20261121120100_absence_reasons.sql:31-112`). The table has no write grant for API roles; every authenticated user can read it (`attendance_marks_select_all`).
- `check_attendance_mark()` (latest in `supabase/migrations/20261027200100_automatic_rotation_week.sql:120-153`) refuses archived participants. For today it requires the group's cell in `current_rotation_week()`. For any other day it accepts any of the group's cells in the plan.
- `current_rotation_week()` (`20261027200100_automatic_rotation_week.sql:37-55`) counts whole weeks from `rotation_state.anchor_week`/`anchor_monday` to the Monday of `facility_today()`. There is no "week on date X" function. Re-anchoring (`set_rotation_week`) rewrites past weeks retroactively, so a computed past week is a best guess.
- The monthly report `/admin/attendance` (`src/pages/admin/attendance.astro`) is driven by `monthly_attendance_totals(p_month)` (admin-only, security invoker) and `src/lib/services/attendance-totals.ts`. Month parsing and navigation live in `src/lib/attendance-months.ts` (tested).
- The hall UI pieces are reusable: `AbsenceMenu` (✕ with the three types, `src/components/attendance/AbsenceMenu.tsx`), `MarkRemaining` ("Pozostali obecni" with confirmation, `src/components/attendance/MarkRemaining.tsx`), `remainingToMark()` (`src/lib/attendance-hub.ts`). `AttendanceList.tsx`'s row is tied to the offline queue, live sync and moves, so it is not reused as a whole.
- `/admin` and `/api/admin` are admin-guarded by `src/middleware.ts:100-105` (JSON 403 for API paths). The nav's Frekwencja item is active on `/admin/attendance/*` too (`AppShell.astro:60`, prefix match).
- PostgREST caps responses at 1000 rows. A month of marks (~50 × 22) exceeds it, so per-day counts must be aggregated in SQL.
- `public/sw.js` caches only the Obecność pages and two GET APIs, so a new `/admin` page and `/api/admin` endpoint are never cached.

## Desired End State

- On `/admin/attendance?month=…`, above the totals, a Mon–Fri month calendar shows each weekday up to today with its state: all marked, N unmarked, or not checked at all. Days inside the correction window link to the day screen. Days outside it link read-only.
- `/admin/attendance/day?date=YYYY-MM-DD` lists every active participant (plus archived ones who have a mark that day, read-only), grouped by group. Each row shows the participant's workshop that day, the mark and who made it. Inside the window the admin can set ✓ / ✕ with a type / clear, and use "Pozostali obecni". Previous/next weekday links and a link back to the month.
- The database is the gate: `admin_set_attendance()` refuses non-admins, weekends, future days and days before the window. It stores the participant's workshop for that day and stamps `marked_by = admin`, `marked_at = now()`. A correction therefore beats any older queued tap that arrives afterwards.
- Monthly totals reflect corrections with no change to `monthly_attendance_totals()`.

Verified by pgTAP (`attendance_correction.test.sql`), unit tests for the window/calendar helpers and the service mapping, smoke steps for the endpoint and its admin guard, and a manual walkthrough.

### Key Discoveries:

- `check_attendance_mark()` already accepts a past day for any of the group's cells (`20261027200100_automatic_rotation_week.sql:144-149`), so a correction needs no trigger change. For today it needs the current week's cell, which "that day's week" equals by construction.
- `week_monday(date)` exists and differences between Mondays are whole multiples of 7, so the week formula generalises to any date without the truncating integer division going wrong for days before the anchor.
- `require_staff()` is not executable by API roles. The new writer checks `is_admin()` itself, the same way `monthly_attendance_totals()` does.
- Lessons: no new table, so no grant/TRUNCATE work beyond function grants. Amend this plan in the same phase when a signature or path changes.

## What We're NOT Doing

- No correction by caregivers, and no widening of `set_attendance_at`'s 3-day window.
- No offline queue for corrections and no service-worker caching of the new page or endpoint.
- No moves for past days. Where someone was during a past day is not corrected.
- No marking of archived participants (the trigger keeps refusing). Un-archive first if needed. They are shown read-only when they have a mark that day.
- No history of rotation anchors: the workshop stored for a past day is computed from today's anchor and can be wrong after a week correction. The totals do not depend on `room_id`.
- No public-holiday calendar: holidays show up as "not checked" weekdays, and the admin ignores them.
- No change to `monthly_attendance_totals()`, the hall screens or the offline queue.
- No guided-tour steps for the new screen.
- No fix for the existing behaviour where a clear followed by an older queued tap (within 3 days) brings the mark back. A correction clear has the same property as a caregiver's clear today.

## Implementation Approach

Three thin layers, mirroring the totals feature. (1) The database owns every rule: one writer and two admin-only readers, plus a reusable "rotation week on a date" helper that `current_rotation_week()` is rebuilt on. (2) A service, zod schema, pure date helpers and one JSON endpoint (`GET` the day, `POST` one or more marks). (3) An Astro page with a React island for the day, and a server-rendered month calendar on Frekwencja. The writer computes the room itself, so the client never sends a `roomId` and cannot pick a wrong one.

## Critical Implementation Details

- **Expand-only migration.** `current_rotation_week()` keeps its signature and result (it becomes `rotation_week_on(facility_today())`), so the currently deployed code keeps working when CI pushes the migration before the code.
- **One window definition in two places.** The database is authoritative (`p_day >= date_trunc('month', facility_today() - interval '1 month')::date and p_day <= facility_today() and isodow(p_day) < 6`). The TS helper only decides what the UI offers. Unit tests pin the TS side to the same boundaries as the pgTAP tests (1st of previous month in, last day of the month before out, Saturday/Sunday out, tomorrow out).

## Phase 1: Database

### Overview

Rules and read models in SQL, fully covered by pgTAP.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261126130000_attendance_correction.sql`

**Intent**: Add the functions the correction screen needs and rebuild `current_rotation_week()` on a date-parameterised helper.

**Contract**:

- `public.rotation_week_on(p_day date) returns smallint`: sql, stable, security invoker, `set search_path = ''`. Same formula as `current_rotation_week()` with `week_monday(p_day)` in place of `week_monday(facility_today())`. Null without an anchor or weeks. Execute granted to `authenticated`.
- `public.current_rotation_week()`: `create or replace`, body `select public.rotation_week_on(public.facility_today())`. Same signature and grants.
- `public.workshop_on(p_group_id uuid, p_day date) returns uuid`: the room of the group's cell in `rotation_week_on(p_day)`, else the group's cell in `current_rotation_week()`, else null. Stable, security invoker. Not executable by `public`/`anon`; `authenticated` may execute it (it reads only plan tables everyone reads).
- `public.attendance_correction_window_start() returns date`: first day of the previous Warsaw month (`date_trunc('month', facility_today() - interval '1 month')::date`). Used by the writer and the readers' `editable` flag.
- `public.admin_set_attendance(p_participant_id uuid, p_day date, p_status public.attendance_status, p_absence_reason public.absence_reason default null) returns timestamptz`: plpgsql, **security definer**, `set search_path = ''`.
  - Raises `42501` unless `(select public.is_admin())`.
  - Raises `attendance_day_weekend` (check_violation) for isodow 6/7.
  - Raises `attendance_day_outside_window` for `p_day > facility_today()` or `< attendance_correction_window_start()`.
  - Null status deletes that day's mark unconditionally and returns null.
  - Otherwise resolves the room with `workshop_on(participant.group_id, p_day)`; a null group or room raises `attendance_no_workshop`.
  - Upserts on `(participant_id, day)` with `marked_by = auth.uid()`, `marked_at = now()`, reason kept only when absent (as `set_attendance`). The existing trigger still refuses archived participants.
  - Returns `marked_at`. Execute revoked from `public, anon`, granted to `authenticated`.
- `public.attendance_day(p_day date)`: plpgsql, stable, security invoker, admin-only (42501 otherwise). Returns table `(participant_id, first_name, last_name, archived boolean, group_id, group_name, room_id, room_name, status, absence_reason, marked_at, marked_by_first_name, marked_by_last_name)`.
  - Rows: every participant with `archived_at is null`, plus archived ones with a mark on `p_day`.
  - `room_*` is the stored mark's room when there is a mark, else `workshop_on(group, p_day)`.
- `public.attendance_month_days(p_month date)`: plpgsql, stable, security invoker, admin-only. Returns table `(day date, present integer, absent integer, unmarked integer, editable boolean)` with one row per weekday of the month up to `facility_today()`.
  - `unmarked` counts active participants whose group has a cell in the plan and who have no mark that day.
  - `editable` is the window rule above.

#### 2. pgTAP tests

**File**: `supabase/tests/database/attendance_correction.test.sql`

**Intent**: Pin every rule of the three new functions and the unchanged behaviour of `current_rotation_week()`. Setup follows `absence_reasons.test.sql` (demote real admin, own plan with two weeks, anchor set so today and last week differ).

**Contract**: cases:

- **Window boundaries:**
  - admin marks the 1st of the previous month (pass);
  - the last day of the month before that (`attendance_day_outside_window`);
  - tomorrow (outside window);
  - a Saturday and a Sunday (`attendance_day_weekend`);
  - today (pass, stored in today's workshop, trigger satisfied).
- **Roles and stored mark:**
  - a caregiver and anon are refused with 42501 on all three functions;
  - the stored `room_id` is the group's cell in that day's computed week, not the current week;
  - `marked_by` is the admin and `marked_at` is now;
  - the reason is dropped on present and kept on absent;
  - clear deletes the mark.
- **Later tap wins:**
  - a later `set_attendance_at` with an older `tappedAt` does not overwrite the correction;
  - archived participant refused (`attendance_participant_archived`);
  - group-less participant refused (`attendance_no_workshop`).
- **Readers:**
  - `attendance_day` lists active participants with and without marks, and an archived participant only when marked that day, including the marker's name;
  - `attendance_month_days` returns weekdays only, stops at today, counts present/absent/unmarked correctly and flags `editable` at the window edge;
  - `rotation_week_on` wraps correctly for a day before the anchor Monday;
  - `current_rotation_week()` equals `rotation_week_on(facility_today())`.

### Success Criteria:

#### Automated Verification:

- Migration applies on a fresh stack: `npx supabase db reset`
- Database tests pass: `npx supabase test db`

#### Manual Verification:

- None.

**Implementation Note**: After automated verification passes, pause for confirmation before Phase 2.

---

## Phase 2: Service, API and helpers

### Overview

Typed access to the functions, the JSON endpoint, pure date helpers and smoke coverage.

### Changes Required:

#### 1. Date helpers

**File**: `src/lib/attendance-correction.ts` (+ `src/lib/attendance-correction.test.ts`)

**Intent**: Pure functions shared by the page, the month calendar and the endpoint's early validation.

**Contract**:

- `correctionWindowStart(today: string): string`
- `isCorrectable(day: string, today: string): boolean`, matching the SQL window
- `isWeekday(day: string): boolean`
- `previousWeekday(day: string): string`
- `nextWeekday(day: string, today: string): string | null`, null past today
- `monthWeeks(month: string, today: string): (string | null)[][]`: Mon–Fri rows of the month, with null padding and null for days after today
- `parseDay(value, today): string | null`: valid `YYYY-MM-DD`, weekday, not in the future, not before `FIRST_MONTH`

Tests cover the window edges across a year boundary (today 2027-01-05 → window starts 2026-12-01), weekends and month padding.

#### 2. Schema and types

**Files**: `src/lib/schemas/attendance-correction.ts`, `src/types.ts`

**Intent**: Validate the POST body and type the read models.

**Contract**:

- POST body: `{ day: YYYY-MM-DD, marks: [{ participantId: uuid, status: "present" | "absent" | null, absenceReason?: AbsenceReason | null }] }` with 1–200 marks and unique participant ids.
- New types:
  - `CorrectionDay`: `day`, `editable`, `groups` of rows;
  - `CorrectionRow`: id, names, archived, group, workshop `{id, name} | null`, `mark: AttendanceMark | null`, `markedBy: string | null`;
  - `MonthDay`: day, present, absent, unmarked, editable.

#### 3. Service

**File**: `src/lib/services/attendance-correction.ts` (+ `.test.ts` for the row mapping and grouping, like `attendance-totals.test.ts`)

**Intent**: Call the three functions and map their rows. Group the day by group name (no group last), each group by last then first name, as the totals do.

**Contract**:

- `getCorrectionDay(supabase, day)`, `getMonthDays(supabase, month)`, `correctAttendance(supabase, day, marks)`.
- `correctAttendance` calls `admin_set_attendance` once per mark (concurrently) and returns `{ participantId, ok, message? }[]`, so one refused mark does not fail the others.
- Error map:
  - `attendance_day_outside_window` → "Można poprawiać tylko bieżący i poprzedni miesiąc.";
  - `attendance_day_weekend` → "W weekendy ŚDS jest nieczynny.";
  - `attendance_no_workshop` → "Grupa uczestnika nie ma pracowni w planie tego dnia.";
  - `attendance_participant_archived` → existing `PARTICIPANT_ARCHIVED`;
  - `42501` → "Tylko administrator może poprawiać obecność."

#### 4. Endpoint

**File**: `src/pages/api/admin/attendance.ts`

**Intent**: JSON API for the island. Admin-only by the middleware and again by the database.

**Contract**:

- `GET ?day=YYYY-MM-DD` → `CorrectionDay` (400 on a bad day).
- `POST` body as above → `{ results, day: CorrectionDay }`, re-read after writing so the island shows what the server stored.
- Status codes: 400 invalid body; 422 when every mark was refused with a rule error; 503 without Supabase.
- Unexpected failures logged with `logError`.

#### 5. Smoke

**File**: `scripts/smoke.mjs` (write mode only, skipped under `SMOKE_MODE=read-only`)

**Intent**: Prove the endpoint over HTTP.

**Contract**:

- Admin corrects a participant for the previous weekday, and `GET` shows the mark.
- Admin is refused for a Saturday.
- A caregiver gets 403 on GET and POST.

### Success Criteria:

#### Automated Verification:

- Unit tests pass: `npm test`
- Type check passes: `npx astro check`
- Lint passes: `npm run lint`
- Smoke passes against a local server: `npm run smoke`

#### Manual Verification:

- None.

**Implementation Note**: After automated verification passes, pause for confirmation before Phase 3.

---

## Phase 3: Screens and docs

### Overview

The day screen, the month calendar and the rule updates in AGENTS.md.

### Changes Required:

#### 1. Day page

**File**: `src/pages/admin/attendance/day.astro`

**Intent**: Server-render the day for `?date=` (invalid or missing → redirect to `/admin/attendance`) inside `AppShell`. Title "Korekta obecności", subtitle the long Polish date.

**Contract**:

- Prev/next weekday links (next stops at today) and "← Frekwencja" back to the day's month.
- A notice when the day is outside the window: "Ten dzień można tylko przejrzeć."
- Mounts the island with the initial `CorrectionDay`.

#### 2. Correction island

**File**: `src/components/admin/AttendanceCorrection.tsx`

**Intent**: Per-group lists of rows with ✓ and `AbsenceMenu` (reused), and `MarkRemaining` (reused, count from `remainingToMark` with `away: null`). Every write is a `POST` to `/api/admin/attendance`.

**Contract**:

- **Row content**: name; status line with the workshop that day and "Oznaczył(a) <imię nazwisko>, <d.MM> <HH:mm>" when marked.
- **Saving**: a row is busy while its write is in flight. On success the returned `day` replaces the state; on failure a toast shows the message and the row keeps its previous mark. No optimistic state survives an error.
- **Disabled rows**: controls are disabled when not `editable`, for archived rows and for rows without a workshop ("Brak pracowni w planie").
- **Summary**: a counter at the top shows "Obecni X · Nieobecni Y · Do sprawdzenia Z".
- **Code conventions**: classes merged with `cn()`, no directives, any hook in `src/components/hooks/`.

#### 3. Month calendar on Frekwencja

**Files**: `src/pages/admin/attendance.astro`, `src/components/AttendanceMonthDays.astro`

**Intent**: Above the legend, a Mon–Fri grid of the month from `getMonthDays` + `monthWeeks`.

**Contract**:

- **Cell content**: each day shows its number and a state with icon and word, never colour alone:
  - ✓ "komplet" when `unmarked = 0`;
  - "N do sprawdzenia" in warning tone when partly marked;
  - "nie sprawdzono" when nothing is marked at all;
  - today labelled "dziś".
- **Links**: cells link to `/admin/attendance/day?date=`. Non-editable days are still links (read-only screen).
- **Errors**: a failure to load the days shows a `Notice` and leaves the totals intact.
- **Mobile**: the grid fits 5 columns at 360px with the 16px gutter.

#### 4. Rules

**File**: `AGENTS.md`

**Intent**: Keep the hard rules true.

**Contract**:

- **Roles**: admin-only list gains "correct attendance for past days (current and previous month)".
- **Offline-safe marks**: the admin's corrections on `/admin/attendance/day` are the one write that does not go through the queue (online only, not cached).
- **Attendance marks**: written through `set_attendance`, `set_attendance_at` or `admin_set_attendance` (admin only, weekdays from the 1st of the previous Warsaw month to today; stores that day's workshop; `marked_at = now()` so it beats older queued taps).
- **Testing**: correction rules are in `attendance_correction.test.sql`.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Unit tests pass: `npm test`
- Build passes: `npm run build`
- Database tests pass: `npx supabase test db`

#### Manual Verification:

- As admin, Frekwencja shows the month grid; an unchecked past weekday reads "nie sprawdzono" and opens the day screen.
- On the day screen, "Pozostali obecni" marks everyone, one person is switched to absent "Chorobowe", and the totals for the month change accordingly.
- A day in the month before the previous one opens read-only with all controls disabled.
- Going offline (DevTools) and tapping ✓ shows an error toast and leaves the mark unchanged.
- As a caregiver, `/admin/attendance/day` redirects to the dashboard.
- Layout works at 360px width in light and dark mode.

---

## Testing Strategy

### Unit Tests:

- `attendance-correction.test.ts`:
  - window start across a year boundary;
  - `isCorrectable` at the first day of the previous month, the day before it, today and tomorrow;
  - weekend rejection;
  - `previousWeekday` from a Monday;
  - `nextWeekday` stops at today;
  - `monthWeeks` padding for a month starting on Wednesday and on Saturday.
- `services/attendance-correction.test.ts`: grouping and sorting, the marker name, archived rows, error-message mapping.

### Integration Tests:

- pgTAP as listed in Phase 1.
- Smoke as listed in Phase 2.

### Manual Testing Steps:

1. Leave a weekday unmarked locally, open Frekwencja, follow the "nie sprawdzono" cell, use "Pozostali obecni", then change one person to absent.
2. Re-check the month totals.
3. Queue an offline tap as a caregiver for that same day (within 3 days), reconnect, and confirm the admin's later correction stays.

## Performance Considerations

- The day read is one RPC returning about 60 rows. The month grid is one RPC returning at most 23 rows, so the 1000-row cap never applies.
- "Pozostali obecni" sends one POST with up to ~60 marks. The service runs the RPCs concurrently (the Worker queues beyond its connection limit), which is acceptable for an occasional admin action.

## Migration Notes

- Additive except the body of `current_rotation_week()`, which is replaced with an equivalent. Safe to push before the code deploys.
- No data backfill.

## References

- Totals feature (same layering): `context/archive/2026-10-25-monthly-attendance-totals/plan.md`
- Writers to mirror: `supabase/migrations/20261121120100_absence_reasons.sql:31-112`
- Trigger: `supabase/migrations/20261027200100_automatic_rotation_week.sql:120-153`
- Reused UI: `src/components/attendance/AbsenceMenu.tsx`, `src/components/attendance/MarkRemaining.tsx`, `src/lib/attendance-hub.ts`

## Implementation Addenda

- Phase 1: `admin_set_attendance()` checks the window before the weekend, so a future day always reports `attendance_day_outside_window`. Group K's only cell in the test is in room A (a workshop hosts one group per week, primary key `(week, room_id)`).
- Phase 2: the service also exports `isRefusal()` / `CorrectionRefusal` and `CORRECTION_RULE_MESSAGES` (the endpoint uses them for 422 vs 500). The smoke step "the correction screen renders for admin" moves to Phase 3, where the page exists.
- Phase 3: an invalid `?date=` shows a notice ("Nie ma takiego dnia do pokazania.") with the link back to Frekwencja instead of redirecting: a top-level `return Astro.redirect()` crashes ESLint's `no-misused-promises`, and no other page redirects from frontmatter. The month grid cells show the day number plus an icon (✓ / ⚠ with the count / dashed circle), each with a full spoken label; the words ("komplet", "liczba osób do sprawdzenia", "nie sprawdzono") are in a legend under the grid, since they do not fit five columns at 360px. Smoke also checks that the month grid links the corrected day. `getCorrectionDay(supabase, day, today)` takes `today` and computes `editable` with `isCorrectable` (the same rule as the SQL). Today's grid cell is marked by a ring, `aria-current` and its spoken label rather than a visible "dziś". The marker line reads "Oznaczył(a): <name>, dd.MM, HH:mm".
- Implementation review (reviews/impl-review.md), fixed in the Phase 1 migration before it was ever pushed:
  - **One call per save.** `admin_set_attendance_many(p_day, p_marks jsonb, p_only_unmarked)` (security invoker) applies a list of marks in one request and one transaction, answering each mark in order. The service makes one `rpc()` instead of one per mark, which stays under the Workers subrequest cap.
  - **"Pozostali obecni" only fills gaps.** `admin_set_attendance` gains `p_only_unmarked` (`attendance_already_marked`), and "Pozostali obecni" sends `onlyUnmarked`, so a mark made since the screen loaded stays.
  - **No marks before joining.** A participant is listed, counted as unmarked and markable only from the Warsaw date of `created_at` (`attendance_before_joining`). The month grid counts unmarked by `workshop_on()` for that day, the same people the screen and the bulk action offer.
  - **Clears check the participant first.** A clear runs the participant lookup and the archived check before deleting.
  - **The screen keeps the newest state.** The island applies only the newest request's answer, and a failed reload after a save says the change was saved. The POST answers 422/500 with the stored day as well.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database

#### Automated

- [x] 1.1 Migration applies on a fresh stack: `npx supabase db reset` — 0c56f49
- [x] 1.2 Database tests pass: `npx supabase test db` — 0c56f49

### Phase 2: Service, API and helpers

#### Automated

- [x] 2.1 Unit tests pass: `npm test` — 256708a
- [x] 2.2 Type check passes: `npx astro check` — 256708a
- [x] 2.3 Lint passes: `npm run lint` — 256708a
- [x] 2.4 Smoke passes against a local server: `npm run smoke` — 256708a

### Phase 3: Screens and docs

#### Automated

- [x] 3.1 Lint passes: `npm run lint` — 10d716e
- [x] 3.2 Type check passes: `npx astro check` — 10d716e
- [x] 3.3 Unit tests pass: `npm test` — 10d716e
- [x] 3.4 Build passes: `npm run build` — 10d716e
- [x] 3.5 Database tests pass: `npx supabase test db` — 10d716e

#### Manual

- [x] 3.6 As admin, Frekwencja shows the month grid; an unchecked past weekday reads "nie sprawdzono" and opens the day screen — 10d716e
- [x] 3.7 On the day screen, "Pozostali obecni" marks everyone, one person is switched to absent "Chorobowe", and the totals change accordingly — 10d716e
- [x] 3.8 A day in the month before the previous one opens read-only with all controls disabled — 10d716e
- [x] 3.9 Going offline and tapping ✓ shows an error toast and leaves the mark unchanged — 10d716e
- [x] 3.10 As a caregiver, `/admin/attendance/day` redirects to the dashboard — 10d716e
- [x] 3.11 Layout works at 360px width in light and dark mode — 10d716e
