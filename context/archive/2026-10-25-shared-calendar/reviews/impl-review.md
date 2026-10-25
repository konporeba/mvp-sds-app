<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Shared Calendar

- **Plan**: context/changes/shared-calendar/plan.md
- **Scope**: Full plan (Phases 1–5 of 5)
- **Date**: 2026-10-25
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

All automated checks passed at the end of phase 5 (lint, astro check, 68 unit tests, build, pgTAP, smoke). The migration is additive, RLS and column grants match the plan, truncate is tested, and the announce rules are enforced in the database. The two deviations from the plan (`announce_kind`, no admin navigation item) are recorded in its addendum. The manual rows rest on the user's confirmation; 5.3 needs a production deploy and cannot be seen in the diff.

## Findings

### F1 — A past event moved to a future date is announced as "zmieniono termin"

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261026140000_calendar_events.sql:130
- **Detail**: On update the trigger always sets `announce_kind = 'changed'`. An event entered with a past date was never announced (`announced_at` null), so nobody was told about it; when the admin later corrects the date to a future day, staff receive "zmieniono termin" about an event they never heard of. The wording should be "nowe wydarzenie" when the event had no earlier announcement.
- **Fix**: Set the kind to `'new'` when `old.announced_at is null` and `'changed'` otherwise; add a pgTAP case (past event moved to the future is kind `new`). The migration has not reached `main` yet, so it can be edited in place.
- **Decision**: FIXED (kind is 'new' for an event never announced; pgTAP case added; migration edited in place)

### F2 — The update route's re-announce decision and the resend route are not covered by an automated test

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: src/pages/api/admin/calendar/[id].ts:41
- **Detail**: Smoke covers a time change (emails) and a title-only edit (no email), but nothing exercises `POST /api/admin/calendar/[id]/resend`, or the "unsent event is refused when dated in the past" branch; both rely on the manual check 3.5.
- **Fix**: Add smoke steps: resend an announced event and see a second email; resend a past event and get the "nie jest ogłaszane" error.
- **Decision**: FIXED (smoke steps for resend and a refused past-event resend)

### F3 — Every caregiver page now runs an extra database query for the navigation dot

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/AppShell.astro:25
- **Detail**: `AppShell` reads `new_calendar_events` on every page render for caregivers, including the workshop and overview screens. It is a small query and failures only hide the dot, but pages cached by the service worker keep whatever dot state they were rendered with.
- **Fix**: None needed now; if page latency matters, load the dot client-side or cache it for a short time.
- **Decision**: SKIPPED
