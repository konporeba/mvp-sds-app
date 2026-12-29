<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Late attendance correction

- **Plan**: context/changes/late-attendance-correction/plan.md
- **Scope**: Phases 1–3 of 3 (full plan)
- **Date**: 2026-11-27
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 4 warnings, 4 observations (all fixed in triage, 2026-11-27)

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | WARNING |
| Scope Discipline    | PASS    |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | PASS    |
| Success Criteria    | PASS    |

Success criteria notes:

- lint, `astro check` (0 errors), `npm test` (178) and `npm run build` pass.
- `npx supabase test db` fails 1 of 428, only on the local stack with demo data. `attendance_rls.test.sql` #14 is an older test outside this change: it counts every row in `attendance_marks` and saw the 654 demo marks. All 428 passed on a fresh stack at 10d716e.
- `db reset` and `smoke` were not re-run, so that the user's demo data survives. The migration is unchanged since 0c56f49, where both passed.
- Manual checks 3.6–3.11 were confirmed by the user.

## Findings

### F1 — "Pozostali obecni" overwrites marks made after the page loaded

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/components/admin/AttendanceCorrection.tsx:78; supabase/migrations/20261126130000_attendance_correction.sql:140-148
- **Detail**: The day screen is a server-rendered snapshot with no Realtime or refetch, and the window includes today. `remainingToMark` works from that snapshot, and `admin_set_attendance` upserts unconditionally with `marked_at = now()`. Example: the admin opens today's screen at 8:00, caregivers mark three people absent at 8:30, and the admin confirms "Pozostali obecni" at 9:30. Those three become present, and the stamp also beats any of the caregivers' queued taps made before 9:30. The same happens on a past day when queued taps arrive while the screen is open.
- **Fix A ⭐ Recommended**: The bulk action becomes "only if still unmarked" in the database. Add a `p_only_unmarked boolean default false` parameter, or put it in the set-based function from F2, that does `on conflict do nothing`. Skipped rows are reported back.
  - Strength: The rule lives in the database, as AGENTS.md asks, and holds however stale the screen is. It is the same meaning the hall's "Pozostali obecni" has ("everyone unmarked").
  - Tradeoff: A migration plus a schema field, and the island has to show "already marked by someone else" rows.
  - Confidence: HIGH — the upsert path is the only writer involved.
  - Blind spot: Single taps (✓/✕) still overwrite deliberately. That is intended for a correction.
- **Fix B**: The island re-fetches the day just before the confirmation dialog opens.
  - Strength: Client-only, no migration.
  - Tradeoff: Narrows the race but does not close it, and the rule stays in the UI.
  - Confidence: MED.
  - Blind spot: Taps that arrive between the re-fetch and the confirm.
- **Decision**: FIXED via Fix A — `admin_set_attendance(..., p_only_unmarked)` raises `attendance_already_marked`; "Pozostali obecni" sends `onlyUnmarked` (pgTAP + smoke step).

### F2 — Bulk save makes one Worker subrequest per participant

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/attendance-correction.ts:140-152; src/pages/api/admin/attendance.ts:57
- **Detail**: `correctAttendance` makes one `rpc()` call per mark (up to 200), and each call is a separate fetch from the Worker. Add the middleware's auth and role lookups and the read-back. On Workers Free the cap is 50 subrequests per request, so "Pozostali obecni" for the facility's ~50–60 participants fails from roughly the 47th mark: a partial 200, uncoded errors shown as "Nie udało się zapisać", one log line each. On Paid, only 6 connections run at once, so the save is slow. Neither `wrangler.jsonc` nor the docs record the plan.
- **Fix**: One set-based, security-definer `admin_set_attendance_many(p_day date, p_marks jsonb)` that applies every mark in a single transaction and returns a per-participant result (ok / error code). The service makes one `rpc()` call. It is expand-only, and it can carry F1's only-unmarked mode.
  - Strength: One subrequest and one transaction whatever the list size. The per-row rules are reused by calling the existing function inside a sub-block.
  - Tradeoff: A new migration and pgTAP cases. The service and its tests change shape.
  - Confidence: HIGH — the subrequest count is visible in the code. The exact limit depends on the plan.
  - Blind spot: Which Workers plan production runs on was not verified.
- **Decision**: FIXED — `admin_set_attendance_many(p_day, p_marks jsonb, p_only_unmarked)`; the service makes one `rpc()` per save (pgTAP + unit tests).

### F3 — Participants are listed for days before they were added

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261126130000_attendance_correction.sql:198-200 (attendance_day), 258-263 (attendance_month_days)
- **Detail**: Both readers use today's active participants and ignore `participants.created_at`. A participant added on 20 November appears unmarked on every October weekday. The October grid shows "N do sprawdzenia" on every day, and "Pozostali obecni" on an October day credits them with present days they never had, which inflates the previous month's report. The reverse case, someone archived after the day who was never marked, is also missing from the list.
- **Fix A ⭐ Recommended**: Count and list a participant on a day only from the Warsaw date of `created_at`. Add `(p.created_at at time zone 'Europe/Warsaw')::date <= p_day` to both readers and to the writer, as `attendance_not_yet_participant`.
  - Strength: The grid and the bulk action reflect who actually attended then, and the report stays honest.
  - Tradeoff: A participant entered into the app late cannot be back-filled for the days before. An admin who adds someone a week after they started would have to accept that.
  - Confidence: MED — depends on whether `created_at` reflects the real start date in practice.
  - Blind spot: How the manager actually enters new participants.
- **Fix B**: Keep listing them, but leave rows created after the day out of the grid's `unmarked` count and out of "Pozostali obecni". Single taps stay allowed for back-filling.
  - Strength: Keeps back-fill possible without inflating gaps or bulk marks.
  - Tradeoff: More rules to explain, and the count in the grid differs from the list on the screen.
  - Confidence: MED.
  - Blind spot: Same as A.
- **Decision**: FIXED via Fix A — listed, counted and markable only from the Warsaw date of `created_at` (`attendance_before_joining`); the grid counts unmarked by `workshop_on()` for the day (pgTAP; smoke dates its participant back a week).

### F4 — Overlapping saves can show an older state

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/admin/AttendanceCorrection.tsx:103
- **Detail**: Each POST answers with the day re-read after its own writes, and `setData(body.day)` applies whichever response arrives last. Example: the admin taps A then B quickly, A's read-back misses B's write, and A's response lands last. B then looks unmarked although it is saved, and a following "Pozostali obecni" would overwrite B (see F1).
- **Fix**: Keep a request counter in a ref and apply `body.day` only when it is the response of the latest request; otherwise reload.
- **Decision**: FIXED — the island applies only the newest request's answer (request counter in a ref) and catches up with a reload after a failed latest save.

### F5 — A clear skips the participant and archived checks

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261126130000_attendance_correction.sql:123-126
- **Detail**: A null status deletes the mark before the participant is looked up. The trigger fires only on insert or update, so a direct API call can delete an archived participant's past mark, which the plan (line 47) keeps read-only. A clear for an unknown id also returns success instead of 23503. The UI disables archived rows, so this is reachable only through the API.
- **Fix**: Move the participant lookup and the archived check above the delete branch (new migration with `create or replace`), plus a pgTAP case.
- **Decision**: FIXED — the lookup and archived check run before the delete (pgTAP: archived clear refused, unknown clear 23503).

### F6 — "Do sprawdzenia" disagrees between the day screen and the grid

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/components/admin/AttendanceCorrection.tsx:77
- **Detail**: The island counts every active unmarked row, including group-less ones. The grid (`attendance_month_days`) counts only participants whose group has a plan cell, and `remainingToMark` skips rows without a workshop. A group-less participant shows "Do sprawdzenia 1" on the day while the grid says complete and "Pozostali obecni" offers 0.
- **Fix**: Count only active unmarked rows with a workshop (`r.mark === null && r.workshop !== null`) in the island's summary.
- **Decision**: FIXED — the summary counts unmarked rows with a workshop only.

### F7 — A failed reload after a successful save says the change was lost

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/admin/AttendanceCorrection.tsx:104,114
- **Detail**: When the POST succeeds but `body.day` is null, `reload()` runs inside the same try. If it throws, the catch shows "Brak połączenia. Zmiana nie została zapisana." although the change was saved.
- **Fix**: Wrap `reload()` in its own try and show "Zapisano, ale nie udało się odświeżyć listy." on failure.
- **Decision**: FIXED — the reload has its own try; a failure shows "Zapisano, ale nie udało się odświeżyć listy. Odśwież stronę."

### F8 — Small plan deviations not in the addenda

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/late-attendance-correction/plan.md:358-362
- **Detail**: There are five small deviations, which the lesson "Amend the plan when implementation deviates" says to record:
  - `getCorrectionDay(supabase, day, today)` takes `today`, and `editable` comes from `isCorrectable` in TS (the plan has `getCorrectionDay(supabase, day)`).
  - The grid marks today only with a ring and the spoken label, not a visible "dziś".
  - The marker line reads "Oznaczył(a): X, dd.MM, HH:mm".
  - pgTAP checks anon through `has_function_privilege` rather than a call.
  - The `editable = true` edge (`first_open`) is not asserted for `attendance_month_days`.
- **Fix**: Add one addendum line for the first three, and one pgTAP assertion that `first_open` is editable.
- **Decision**: FIXED — addendum lines in plan.md, plus pgTAP "the first weekday of the previous month is editable".

## Triage outcome

All eight findings were fixed. The fixes amend the Phase 1 migration in place, which is safe because it had never been pushed (`0c56f49` is on no remote).

Checks after the fixes:

- lint, `astro check` (0 errors) and the build pass.
- `npm test`: 180 tests pass.
- `npx supabase test db`: 440 tests pass, with the local demo marks set aside.
- `npm run smoke`: every step passes, including "smoke participant was added a week ago" and "Pozostali obecni leaves a marked participant as they are".
