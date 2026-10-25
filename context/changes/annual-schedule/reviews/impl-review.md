<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Annual Schedule (Group Rotation)

- **Plan**: context/changes/annual-schedule/plan.md
- **Scope**: Full plan (Phases 1–5 of 5), git range 5e4acaa..1af1f06
- **Date**: 2026-10-25
- **Verdict**: NEEDS ATTENTION (triaged 2026-10-25: 7 fixed, 1 accepted)
- **Findings**: 0 critical, 3 warnings, 5 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | WARNING |
| Scope Discipline    | PASS    |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | PASS    |
| Success Criteria    | WARNING |

These automated checks were re-run on the merged code on 2026-10-25:

- lint passes;
- `astro check` reports 0 errors and 0 warnings;
- the build passes;
- `supabase test db` passes all 123 tests;
- deploy run 40138346655 is green, including the 90-step CI smoke.

All 30 Progress rows are checked. The manual rows have the user's confirmation, including the production entry of the real 2026 plan.

What the reviewers checked and found clean:

- Grants match the policies exactly; nothing is granted to anon and truncate is denied on all five tables.
- A caregiver can't write through tables, functions, upserts or foreign-key actions.
- The security-definer triggers have `search_path=''` and EXECUTE revoked.
- The migration only adds things, so it is safe for the code that was running before the deploy.
- All route input is validated with zod, and malformed ids return 404.
- There is no XSS: the `onsubmit` confirmations interpolate only Roman week numbers.
- Caregiver pages never show participant dates.
- The Warsaw-time week logic is correct on Workers.
- Smoke cleanup leaves an existing plan untouched.

## Findings

### F1 — Adding a plan column doesn't lock the room (the same race S-02 fixed)

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261024213712_create_group_rotation.sql:145
- **Detail**: `check_rotation_workshop()` reads the room with a plain `select`. If `set_rotation_workshops` adds room X while another transaction archives X, both checks pass on their own snapshots and both commit. The plan is then left with a column on an archived workshop, which caregivers see as "—" because they can't read archived rooms. This is exactly the race `20261024202429_lock_room_in_profile_workshop_check.sql` closed for caregiver workshops in S-02, now repeated in a new trigger. It takes two admin tabs acting at the same moment.
- **Fix**: A new expand-only migration that re-creates `check_rotation_workshop()` with `... for share`, using the same signature and a comment explaining why. It is a recurring pattern, so it is a good candidate for a lessons rule.
- **Decision**: FIXED: migration `20261025075516_lock_room_in_rotation_workshop_check.sql` reads the room `for share`. Both orders were reproduced with two concurrent sessions: add-then-archive refuses the archive (`room_archive_in_rotation`); archive-then-add refuses the column (`rotation_room_archived`).

### F2 — Saving the column list with nothing ticked wipes the whole plan

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/lib/schemas/rotation.ts:31-33
- **Detail**: The plan specifies `workshopsSchema` as "a non-empty array of distinct uuids", but the code has no `.min(1)`. Unticking every workshop posts no `roomId`. The empty list passes validation, and `set_rotation_workshops` deletes every column, which takes every cell with it through the cascade. The only guard is the browser confirmation, and that appears only when the dropped columns have cells.
- **Fix**: Add `.min(1, "Wybierz co najmniej jedną pracownię")` to `workshopsSchema`.
- **Decision**: FIXED: `workshopsSchema` requires at least one workshop ("Wybierz co najmniej jedną pracownię").

### F3 — pgTAP leaves some caregiver and anon paths untested

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: supabase/tests/database/rotation_rls.test.sql:50-110
- **Detail**: The grants are correct today (checked in the database), but the tests don't lock them in:
  - Caregiver reads are asserted for groups, weeks and state, but not for columns and cells.
  - Caregiver write attempts cover inserts and the group update and delete only. Deleting a week, updating or deleting a column, deleting a cell and updating `rotation_state` directly are not tested.
  - Unlike `roster_rls.test.sql:129-136`, nothing asserts that anon can't read the five new tables.
- **Fix**: Add the missing assertions: caregiver reads of columns and cells; caregiver delete and update attempts (0 rows changed); anon read refused on all five tables.
- **Decision**: FIXED: 12 assertions added: caregiver reads of columns and cells; caregiver delete/update on weeks, columns, cells and state change nothing; anon can read none of the five tables. Rotation suite 60, full suite 135.

### F4 — Duplicate-key errors outside the grid show the "one workshop per week" message

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/rotation.ts:9, src/pages/admin/schedule.astro:112
- **Detail**: `"23505"` always maps to "Grupa może mieć tylko jedną pracownię w tygodniu." Two other situations also produce a 23505:
  - Two "Dodaj tydzień" posts that overlap both try to insert N+1. It's a plain form with no double-submit guard; a second click that doesn't overlap the first adds two weeks.
  - Two tabs saving the grid at once collide.

  Either way the message is misleading.

- **Fix**: Map 23505 per call: in `addWeek`, to "Ten tydzień został już dodany — odśwież stronę"; in `saveGrid`, keep the current message. Also disable the add-week button while its form is submitting.
- **Decision**: FIXED: `addWeek` maps 23505 to "Ten tydzień został już dodany — odśwież stronę."; the week forms on /admin/schedule submit once (a confirm cancel does not count; reset on back/forward-cache restore). Two simultaneous adds checked: one added, one got the new message.

### F5 — A group whose only members are archived shows "brak uczestników" but can't be deleted

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/groups.ts:66-78
- **Detail**: `countGroupMembers` counts only active participants. Archived participants still hold `group_id`, and the foreign key is `on delete restrict`, so deleting such a group fails with "grupa ma uczestników" even though the list showed none.
- **Fix**: Count archived members too and show them, e.g. "2 uczestników (w tym 1 zarchiwizowany)". Deletion stays restricted.
- **Decision**: FIXED: `countGroupMembers` counts archived members too; /admin/groups shows e.g. "brak aktywnych · 1 w archiwum". Checked by archiving and restoring a participant.

### F6 — Deleting a room in the plan advises archiving it, which is also refused

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/rooms.ts:10
- **Detail**: For a room that is a plan column, delete fails with 23503 and the message "Nie można usunąć — pokój jest w użyciu. Zarchiwizuj go zamiast tego." Following that advice leads straight into the second refusal, "Ta pracownia jest w planie zajęć. Najpierw usuń ją z planu."
- **Fix**: Change the 23503 message to "Nie można usunąć — pokój jest w użyciu (w planie zajęć, u pracowników albo w historii). Zarchiwizuj go albo najpierw usuń z planu."
- **Decision**: FIXED: the room 23503 message now reads "Nie można usunąć — pokój jest w użyciu (w planie zajęć, u pracowników albo w historii). Zarchiwizuj go albo najpierw usuń z planu."

### F7 — Adding and removing weeks at the same moment could leave a gap

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261024213712_create_group_rotation.sql:78-99
- **Detail**: `check_rotation_week()` reads `max(number)` from its own snapshot. An insert of N+1 and a delete of N in two concurrent sessions can both pass and leave the numbering 1…N-1, N+1. A single statement touching several rows is safe. With one admin this is theoretical.
- **Fix**: Accept it, or take `lock table public.rotation_weeks in share row exclusive mode` in the trigger, in the same follow-up migration as F1.
- **Decision**: SKIPPED: accepted; one admin, theoretical, and a gap would be visible and fixable by hand.

### F8 — Small undocumented drifts

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: plan.md "Deviations"
- **Detail**: Behaviour is equivalent or better in each case, but the plan doesn't record:
  - the duplicate-group check lives in the grid route (`duplicateInWeek`), not in `gridSchema`;
  - the admin home shows "Tydz. III" rather than a bare "III";
  - `isWeekStale` uses `en-US` `formatToParts` rather than `en-CA`;
  - smoke creates two plan workshops, not one, so the duplicate test is real;
  - the AGENTS.md rule is reworded, and the "Participant data" rule also changed from "home workshop" to "group".
- **Fix**: Add these lines to the plan's Deviations section.
- **Decision**: FIXED: the drifts and a "Fixes from the implementation review" list were added to the plan, above Progress.
