<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Decision and Plan-Evaluation Reminders

- **Plan**: context/changes/deadline-reminders/plan.md
- **Scope**: Full plan (Phases 1–5 of 5)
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

Automated checks at the end of phase 5 all passed (lint, astro check, 51 unit tests, build, 245 pgTAP tests, smoke). The migration is additive; the service-role module calls RPCs only and the lint exception names exactly two files. Manual rows 5.3 and 5.4 depend on a production deploy and cannot be seen in the diff; they rest on the user's confirmation.

## Findings

### F1 — The heartbeat is written even when the job's own steps failed

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/reminder-job.ts:104
- **Detail**: `record_reminder_run` always runs last. If `run_deadline_reminders` or `pending_reminder_emails` errors on every run (a broken function, a revoked grant), no reminder is created or emailed, yet each run still writes a fresh heartbeat, so the dashboard never shows "Sprawdzanie przypomnień nie działa". The plan promises that a dead checker is visible; only log lines would reveal this one.
- **Fix**: Skip `record_reminder_run` when the create or pending step returned an error, so the heartbeat goes stale and the existing 36 h warning appears; add a Vitest case (the current test expects the run to be recorded after failures).
- **Decision**: FIXED (no heartbeat when a core step fails; test updated)

### F2 — Reverting a date to an earlier value reopens old reminders without a new email

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261026120000_deadline_reminders.sql:57
- **Detail**: A reminder is open while its `due_date` equals the current date. If the admin changes a date and then changes it back (for example after a typo), the original rows become open again with `emailed_at` still set, so they appear on the dashboard but are not emailed again. Acceptable for the PRD's rule (a new date restarts reminders); noted so it is a known behaviour.
- **Fix**: None needed.
- **Decision**: FIXED + ACCEPTED-AS-RULE: State derived from a mutable value needs an explicit rule for reverts (pgTAP case documents the behaviour)

### F3 — The stale-checker warning shows a UTC date

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/components/DeadlineReminders.astro:30
- **Detail**: `health.lastRunAt.slice(0, 10)` is the UTC date in ISO form ("2026-10-24"), while every other date in the app is shown as dd.mm.yyyy in Warsaw time.
- **Fix**: Format it with `formatDate(facilityToday(new Date(health.lastRunAt)))`.
- **Decision**: FIXED (date shown with formatDate in Warsaw time)

### F4 — Small differences from the written plan

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/lib/reminders.ts:30
- **Detail**: The plan gave `reminderLabel(kind, stage, dueDate, today)`; the implementation drops `stage` because the text does not depend on it. The plan also named `/__scheduled` for local triggering; this wrangler version uses `/cdn-cgi/handler/scheduled` (README has the right path). Both are benign.
- **Fix**: None needed; optionally note them in the plan as an addendum.
- **Decision**: FIXED + ACCEPTED-AS-RULE: Amend the plan when implementation deviates (addendum added to plan.md)
