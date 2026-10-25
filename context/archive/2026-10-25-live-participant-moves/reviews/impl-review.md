<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Live Participant Moves

- **Plan**: context/changes/live-participant-moves/plan.md
- **Scope**: Full plan (Phases 1–6 of 6)
- **Date**: 2026-10-25
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated checks re-run on 2026-10-25 (Node 24.22.1): `npm run lint`, `npx astro check` (0 errors), `npm run build`, `npx supabase test db` (180 tests) and `npm run smoke` (including the Realtime step, 95 ms and 374 ms) all pass. All manual Progress rows are checked; 6.5 (production tablets) was ticked by the user as checked another way, so it has no evidence in the diff.

## Findings

### F1 — Realtime events refetch while the tab is hidden

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/hooks/useLiveSync.ts:78
- **Detail**: The poll timer stops when the tab is hidden, but the socket stays open and `signal()` still schedules `refresh()` on every change event. A background tab on a metered SIM keeps refetching on every mark or move anywhere in the facility, which the plan's "hidden tab stops requests" intends to avoid. The visibility handler already refetches on return, so skipping hidden refetches loses nothing.
- **Fix**: In `signal`, return early when `document.hidden`.
- **Decision**: FIXED — `signal` returns early while `document.hidden`

### F2 — The optimistic write path is duplicated in two islands

- **Severity**: OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architecture
- **Location**: src/components/attendance/AttendanceList.tsx:127, src/components/attendance/LocationList.tsx:70
- **Detail**: `sendMove` repeats about 40 lines in both islands: the pending-id bookkeeping, the `lastWriteAt` guard, the 401 / network / 404-422 handling, and the refetch after a write. S-06 puts the offline queue behind this exact seam, so it would have to change both copies in step.
- **Fix**: Extract a shared hook (for example `useMoveSender`) that owns pending ids, `lastWriteAt`, errors and the POST, and takes `apply` and `revert` callbacks from each island.
  - Strength: one place for S-06 to insert the queue; one copy of the guard that keeps your own Realtime echo from undoing a tap.
  - Tradeoff: touches two working islands after manual testing passed; the callbacks need care because the two state shapes differ.
  - Confidence: MED — the shapes differ (away info vs a location), so the hook boundary is not obvious.
  - Blind spot: S-06 may reshape the seam anyway, making the extraction wasted.
- **Decision**: SKIPPED — S-06 reshapes the seam anyway

### F3 — The plan's Critical Implementation Details no longer match the code

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/live-participant-moves/plan.md (Critical Implementation Details), src/components/hooks/useLiveSync.ts:55
- **Detail**: The plan says the browser client uses `persistSession: false`. That option makes supabase-js ignore the cookie session, so the code keeps the session on and sets only `autoRefreshToken: false`. Other benign deviations: `LocationEntry` gained a `home` room (for an instant optimistic "Wrócił"), and the move buttons are icon-only below the `sm` breakpoint to fit phone rows.
- **Fix**: Add a short addendum to the plan recording these three deviations.
- **Decision**: FIXED — addendum added to plan.md

### F4 — The location rule has no automated test

- **Severity**: OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Success Criteria
- **Location**: src/lib/location.ts
- **Detail**: `resolveLocation` carries the decided counterexamples (newest move by id, a move to the own workshop is "at home", archived rooms ignored, absent beats away). It is covered only indirectly by the smoke flow and manual checks. The plan accepted this because the repo has no unit test runner.
- **Fix**: Leave as is for now; add a test runner (for example Vitest) as its own change and cover `resolveLocation` first.
  - Strength: no new tooling in this change.
  - Tradeoff: precedence rules can regress silently until a runner exists.
  - Confidence: HIGH — consistent with the plan's stated choice.
  - Blind spot: none significant.
- **Decision**: FIXED — Vitest added (`npm test`, CI step) with `src/lib/location.test.ts` (9 tests)
