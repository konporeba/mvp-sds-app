<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Workshop Attendance

- **Plan**: context/changes/workshop-attendance/plan.md
- **Scope**: Full plan (Phases 1–4 of 4)
- **Date**: 2026-10-25
- **Verdict**: APPROVED
- **Findings**: 0 critical, 0 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | PASS |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated checks re-run on 2026-10-25 (Node 24.22.1): `npm run lint`, `npx astro check` (0 errors), `npm run build`, `npx supabase test db` (157 tests) and `npm run smoke` all pass. All manual Progress rows are checked.

## Findings

### F1 — Plan drift, benign: hook signature, switcher placement, dashboard wording

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/components/hooks/useAttendancePolling.ts:5, src/pages/workshop/[roomId].astro:46, src/pages/dashboard.astro
- **Detail**: The hook takes an options object (`roomId, onData, onUnauthorized`) and returns `refresh`, instead of `(roomId, onData, pendingIds)`; pending rows and the stale-response guard (`startedAt`) live in the island. The switcher is a slot inside the island's hero rather than a separate element on the page. The dashboard says "bez pracowni" instead of "nie ma pracowni". Also added beyond the plan: a JSON 401 for a profile-less user on `/api/attendance`, and an index on `room_id`. All are sound and keep the behaviour the plan describes.
- **Fix**: Leave as is; optionally note the deviations in the plan.
- **Decision**: SKIPPED

### F2 — Error status derived by comparing message strings

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/pages/api/attendance.ts:49
- **Detail**: The POST handler picks 409/422 by comparing `result.message` with exported Polish constants. A reworded message would silently turn into a 500. The foreign-key case (`23503`, "Nie znaleziono uczestnika albo pracowni.") also returns 500 although it is a client error.
- **Fix**: Have `setAttendance` return a status or code alongside the message, and map 23503 to 404/422.
- **Decision**: FIXED — status now comes from `markErrorStatus()` in the service; 23503 maps to 404

### F3 — Poll reads every workshop's marks

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/attendance.ts:46
- **Detail**: `attendance_marks` is filtered by `day` only, so each poll fetches today's marks for all workshops and keeps one workshop's. At this scale (tens of rows) it is negligible, and it matches the plan's "filtered by `day`".
- **Fix**: Add `.in("participant_id", …)` for the listed participants, or leave as is.
- **Decision**: SKIPPED — negligible at this scale

### F4 — Refresh after a 409 races the write guard

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/attendance/AttendanceList.tsx:97
- **Detail**: On 409, `void refresh()` runs before `finally` sets `lastWriteAt`. The refresh's `startedAt` then equals or precedes `lastWriteAt`, and the guard `startedAt < lastWriteAt` may discard the very response meant to fix the stale list. It works only when both land in the same millisecond. The next 10 s poll recovers anyway.
- **Fix**: Trigger the refresh from `finally` after `lastWriteAt` is set (e.g. via a local `needsRefresh` flag).
- **Decision**: FIXED — the refresh runs from `finally`, after `lastWriteAt` is set
