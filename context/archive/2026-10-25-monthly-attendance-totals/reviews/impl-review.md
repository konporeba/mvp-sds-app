<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Monthly attendance totals

- **Plan**: context/changes/monthly-attendance-totals/plan.md
- **Scope**: Full plan (phases 1–2 of 2)
- **Date**: 2026-10-25
- **Verdict**: APPROVED
- **Findings**: 0 critical, 0 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | PASS |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Checks (run at the end of Phase 2, code unchanged since): lint, `astro check`, unit tests (81), build and `supabase test db` (incl. 15 new assertions) pass. Smoke: the four new monthly-totals steps pass; the Realtime move-latency step fails on the local stack, as it did before this change. Manual rows 2.7 and 2.8 confirmed by the user.

Checked against the hard rules: the function is `security invoker`, refuses non-admins itself (42501) and is not executable by `anon`; no new table, so no grant or `truncate` concern; the page lives under `/admin` (route guard) and the rule is also enforced in the database; no participant data beyond names and a group is exposed; marks are counted as stored (no use of the deprecated `home_room_id`).

## Findings

### F1 — Grouping and sorting in `getMonthlyTotals` is untested

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: src/lib/services/attendance-totals.ts:36
- **Detail**: The rule that groups sort by name with natural number order, participants without a group come last, and people sort by last then first name has no unit test (the plan's unit tests cover month parsing only).
- **Fix**: Add a small Vitest file with a fake `rpc` response covering group order, the no-group bucket last and name order.
- **Decision**: FIXED

### F2 — The "Frekwencja" tile on the admin dashboard shows "—" as its count

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/pages/admin/index.astro (sections array)
- **Detail**: Every other tile shows a real number or a short label (the schedule tile shows "Tydz. I"); this one always shows a dash, which reads as a failed load.
- **Fix**: Show the current month's short label (for example "Bieżący miesiąc") or the month name instead of the dash.
- **Decision**: FIXED
