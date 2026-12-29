# Decision and Plan-Evaluation Reminders Implementation Plan

## Overview

Roadmap item S-07 (`context/foundation/roadmap.md`), PRD FR-012 and FR-013. The admin (the manager) is notified in the app and by email one month before a participant's decision expires (`decision_end`) or six-monthly plan evaluation is due (`plan_evaluation_due`), and again one week before if the date has not been changed. Entering a new date restarts the reminders.

A Cloudflare cron on the Worker runs every 6 hours. It calls a service-role-only SQL function that creates the due reminders from `participant_deadlines`, then emails the admin one digest and records the outcome. The dashboard shows the open reminders, email failures and a warning when the checker has stopped running.

## Current State Analysis

- **Dates exist, nothing reads them.** `participant_deadlines` (`decision_kind`, `decision_start`, `decision_end`, `plan_evaluation_due`) is admin-only by RLS (`supabase/migrations/20261024120000_create_rooms_and_participants.sql:49`). The admin edits it through `/admin/participants/[id]`.
- **No scheduler.** `wrangler.jsonc` has `main: @astrojs/cloudflare/entrypoints/server` (fetch only), no `triggers`. No `pg_cron`/`pg_net`.
- **Email works.** `sendEmail` in `src/lib/email.ts` (Resend in production, Mailpit locally/CI); `profiles.email` holds the admin's address (copied from `auth.users`).
- **Service-role rule.** Only `src/lib/services/accounts.ts` may import `src/lib/supabase-admin.ts` (lint, `eslint.config.js:44`), "never for data queries".
- **Dashboard.** `src/pages/dashboard.astro` already has admin-only reminders (`WeekReminder`, participants without a workshop) as a pattern for the new card.
- **Adapter.** `@astrojs/cloudflare/handler` exports `handle(request, env, ctx)`, so a custom `src/worker.ts` can export `fetch` and `scheduled`. It calls `setGetEnv`, so `astro:env/server` works in the scheduled path (to be confirmed in Phase 3).

## Desired End State

- Every active participant's decision end date and plan evaluation date produce at most one reminder per stage (`month`, `week`) per date value. Each is shown on the admin dashboard while that date is still the participant's current date, and is included in one email digest.
- Changing a date closes its open reminders and restarts both stages for the new value. Archiving a participant closes theirs.
- A date entered when a stage is already past gets only the latest stage; the skipped stage is recorded as skipped. A date already in the past gets the week stage worded as expired.
- A failed email is retried on every run until it succeeds or the reminder closes; the dashboard shows "e-mail nie wysłany". If no run has completed for 36 h, the dashboard shows that the checker is not running.
- Verify: pgTAP, Vitest, smoke pass; the manual checks in Phase 5 show a real cron run in production.

### Key Discoveries

- `participant_deadlines` is on `participants` by `on delete cascade`; the new table references `participants` with `on delete restrict` (AGENTS.md).
- A reminder is "open" iff its `due_date` equals the participant's current date for that kind and the participant is active. This needs no state to clear on renewal: a changed date makes the old row not match.
- The `unique (participant_id, kind, stage, due_date)` key makes the checker idempotent under 6-hourly runs and concurrent runs.

## What We're NOT Doing

- No reminders to caregivers, no per-user preferences, no reminder snooze/dismiss/"read" state.
- No reminders after the week stage (an expired, never-renewed date is reminded once, as expired).
- No SMS/push; no calendar events (S-08).
- No HTTP trigger endpoint for the job; no GitHub Actions or `pg_cron` scheduling.
- No change to who may read `participant_deadlines`; no caregiver access to reminders.
- No link in the email body (the app URL is not a configured variable); the dashboard is the place to act.

## Implementation Approach

Database first (additive migration, rules tested in pgTAP with a clock parameter), then the pure digest logic and the job module, then the Worker wiring (the riskiest part, isolated so it can be validated alone), then the dashboard card, then smoke, docs and the production check.

Rules the SQL function implements, for each active participant with a non-null date `d` of kind `decision` (`decision_end`) or `plan_evaluation` (`plan_evaluation_due`), with `today` the Warsaw date:

- `month_on = d - interval '1 month'` (calendar month), `week_on = d - 7`.
- If `today >= week_on`: the `week` stage is due; if `today >= month_on` and no `month` row exists for this `d`, record it as `skipped` (the week reminder covers it).
- Else if `today >= month_on`: the `month` stage is due.
- Rows are inserted with `on conflict do nothing`. A date that moves later (renewal) gets new rows; old rows stay as history.
- Reminder text says "wygasła" when `d < today`.

## Critical Implementation Details

- **Expand-only migration.** New tables, view and functions only; the deployed code ignores them. The cron trigger ships with the code deploy, after the migration.
- **RPC-only service-role module.** The job module may import `supabase-admin` and may only call the four reminder RPCs; it never selects from tables. The lint exception names that file, and AGENTS.md states the "RPC only" limit.
- **Heartbeat seed.** The migration inserts one `reminder_runs` row so "no run for 36 h" is measured from the migration even if the cron never fires.
- **First run after deploy.** Existing dates already inside a window produce reminders at once; the digest keeps this to one email.

## Phase 1: Database — reminders, runs and functions

### Overview

Everything the checker needs lives in the database, executable by `service_role` only.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261026120000_deadline_reminders.sql` (timestamp adjustable)

**Intent**: Add the reminder store, the heartbeat table, the open-reminders view and the four functions.

**Contract**:

- Enums `reminder_kind` (`decision`, `plan_evaluation`) and `reminder_stage` (`month`, `week`).
- `deadline_reminders(id bigint identity, participant_id uuid not null references participants on delete restrict, kind, stage, due_date date not null, skipped boolean not null default false, emailed_at timestamptz, email_attempts int not null default 0, last_error text, created_at timestamptz default now())` with `unique (participant_id, kind, stage, due_date)`.
- `reminder_runs(id bigint identity, ran_at timestamptz default now(), created int, emailed int, failed int)`; migration seeds one row; `record_reminder_run` prunes rows older than 30 days.
- View `open_deadline_reminders` (`security_invoker = true`): not skipped, participant active, `due_date` equals the participant's current date for the kind; exposes participant names, kind, stage, `due_date`, `emailed_at`, `email_attempts`, `last_error`.
- `run_deadline_reminders(p_today date default (now() at time zone 'Europe/Warsaw')::date) returns int` (security definer, `set search_path = ''`): applies the rules above, returns the number of reminders created.
- `pending_reminder_emails() returns table(...)`: open, not skipped, `emailed_at is null` reminders with names, kind, stage, `due_date`, plus the admin's `profiles.email` (one row set; empty when there is no admin or no email).
- `record_reminder_email(p_ids bigint[], p_error text)`: error null sets `emailed_at = now()`; otherwise increments `email_attempts` and stores `last_error` (truncated).
- `record_reminder_run(p_created int, p_emailed int, p_failed int)`.
- RLS on both tables: admin-only `select` via `(select public.is_admin())`; no insert/update/delete policy. `revoke all` on both tables and the view from `anon, authenticated`, grant `select` back to `authenticated`; all four functions `revoke execute from public, anon, authenticated`, `grant execute to service_role`.

#### 2. pgTAP

**File**: `supabase/tests/database/deadline_reminders.test.sql`

**Intent**: Prove the stage rules and the access rules.

**Contract**: Cases (run with an explicit `p_today`): month stage on its day, not a day before; week stage; late date (20 days away) creates the `month` stage only; date 3 days away creates `week` and records `month` skipped; past date creates `week`; rerun creates nothing (idempotent); changing the date closes the old reminders in the view and creates new ones; archived participant excluded; null dates skipped; calendar-month boundary (end 31 Mar → month on 28 Feb); `pending_reminder_emails` returns the admin email and only unsent open rows; `record_reminder_email` success and failure paths; caregiver sees no rows from the table or the view; `authenticated` cannot execute the functions or truncate either table (42501).

### Success Criteria:

#### Automated Verification:

- Migration applies on a fresh reset: `npx supabase db reset`
- Database tests pass: `npx supabase test db`

#### Manual Verification:

- Review that the migration only adds (no drop/rename or changed existing policy)

**Implementation Note**: pause for confirmation after this phase.

---

## Phase 2: Reminder logic and job module

### Overview

The digest text and the job that runs one check, kept free of the Worker so it is testable.

### Changes Required:

#### 1. Pure helpers

**File**: `src/lib/reminders.ts`, `src/lib/reminders.test.ts`

**Intent**: Polish labels and the digest text in one place, used by the email and the dashboard.

**Contract**: `reminderLabel(kind, stage, dueDate, today)` ("Decyzja wygasa …", "Ocena planu do …", "wygasła …", days left via `plural`), `buildDigest(rows, today) → { subject, text }` (subject with the count; one line per participant and reminder, expired ones first). Tests: singular/plural, expired wording, ordering, a long digest.

#### 2. Job module and list service

**File**: `src/lib/services/reminder-job.ts`, `src/lib/services/reminders.ts`, `src/types.ts`

**Intent**: `runReminderJob()` runs one check; `listOpenReminders(supabase)` and `getReminderHealth(supabase)` serve the dashboard with the signed-in admin's client.

**Contract**: `runReminderJob(): Promise<{ created, emailed, failed }>` creates the admin client; with none configured it logs `reminder_job_not_configured` and returns. Calls `run_deadline_reminders`, then `pending_reminder_emails`; if rows exist and an address exists, sends one digest through `sendEmail`, then `record_reminder_email(ids, error|null)`; always ends with `record_reminder_run`. Every RPC error goes to `logError` (no names, no email address). `getReminderHealth` returns the latest `ran_at` and whether it is older than 36 h; `listOpenReminders` reads `open_deadline_reminders`. Vitest covers the job with a fake client and a fake `sendEmail`: nothing due, one digest for many rows, email failure recorded and retried, no admin address, RPC error still records a run.

#### 3. Lint and rules

**File**: `eslint.config.js`, `AGENTS.md`

**Intent**: Allow exactly one more importer of `supabase-admin`, and write down the limit.

**Contract**: `no-restricted-imports` exempts `src/lib/services/accounts.ts` and `src/lib/services/reminder-job.ts`. AGENTS.md service-role bullet: the reminder job may import it to call the four reminder RPCs only, never to select from tables. Add the reminder rules (stages, open = current date, RLS admin-only) to Hard rules.

### Success Criteria:

#### Automated Verification:

- `npm test`, `npm run lint`, `npx astro check`

#### Manual Verification:

- None beyond Phase 3.

---

## Phase 3: Worker cron wiring

### Overview

The Worker runs the job on a schedule while serving the app as before.

### Changes Required:

#### 1. Worker entry and config

**File**: `src/worker.ts`, `wrangler.jsonc`, `src/env.d.ts` (if types are needed)

**Intent**: A custom entrypoint exporting the adapter's `handle` as `fetch` and a `scheduled` handler that calls `runReminderJob()` inside `ctx.waitUntil`.

**Contract**: `wrangler.jsonc` `main` becomes `src/worker.ts`; add `triggers: { crons: ["0 */6 * * *"] }`. The `scheduled` handler catches and logs any thrown error (`reminder_job_failed`), so one failure never poisons the next run. This phase starts with a short spike: `npm run build` and `npm run preview` must still serve every page, and `astro:env/server` must resolve inside `scheduled`. If the adapter cannot take a custom `main`, stop and re-plan (fallback: `pg_cron` + `pg_net`).

### Success Criteria:

#### Automated Verification:

- `npm run build`, `npm run lint`, `npx astro check`, `npm test`

#### Manual Verification:

- `npm run preview` still serves pages and API routes
- A scheduled invocation (`wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled"`, or the preview equivalent) runs the job against the local stack and a digest lands in Mailpit

---

## Phase 4: Dashboard card

### Overview

The manager sees the open reminders in the app.

### Changes Required:

#### 1. Card

**File**: `src/components/DeadlineReminders.astro`, `src/pages/dashboard.astro`

**Intent**: An admin-only card above the other dashboard notices.

**Contract**: Lists open reminders (name, "Decyzja wygasa / Ocena planu do <date>", days left or "wygasła", link to `/admin/participants/<id>`), expired and nearest first. A reminder whose email is unsent shows "e-mail nie wysłany" (with attempts). When `getReminderHealth` says the last run is older than 36 h, a warning "Sprawdzanie przypomnień nie działa od …". Caregivers never get the queries. Tailwind via `cn()`, Polish copy, `role="status"` like the existing notices.

### Success Criteria:

#### Automated Verification:

- `npm run lint`, `npx astro check`, `npm test`, `npm run build`

#### Manual Verification:

- With a decision ending in 20 days, the card shows it after a job run; changing the date clears it; archiving the participant clears it
- A broken email setting shows "e-mail nie wysłany", then clears after the setting is fixed and another run
- Caregivers see no card

---

## Phase 5: Smoke, docs and production check

### Overview

Cover the HTTP-visible contract, document the feature and prove the cron in production.

### Changes Required:

#### 1. Smoke

**File**: `scripts/smoke.mjs`

**Intent**: Admin sets a decision end date 20 days ahead, the script calls `run_deadline_reminders` and `pending_reminder_emails` with the service key, and checks the rows, then that the admin dashboard names the participant and a caregiver's does not. Changing the date removes it from the dashboard.

#### 2. Docs

**File**: `README.md`, `AGENTS.md`

**Intent**: README "Reminders": how the cron works, the 6-hourly schedule, how to trigger it locally, how to read `reminder_runs`; AGENTS.md project-structure notes for `src/worker.ts`.

### Success Criteria:

#### Automated Verification:

- All CI checks: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db`
- Smoke passes: `npm run smoke`

#### Manual Verification:

- After the deploy, the Cloudflare dashboard shows the cron trigger and a run within 6 h; `reminder_runs` has a new row and a digest arrives for any date already in a window
- Switching off the Resend key shows "e-mail nie wysłany" on the dashboard

---

## Testing Strategy

### Unit Tests:

- Digest and label text; the job against a fake client and a fake mailer.

### Integration Tests:

- pgTAP for stages, late/past dates, renewal, archived people, idempotency, access.
- Smoke over HTTP and the RPCs; email delivery is checked by Vitest (fake `sendEmail`) and the manual `--test-scheduled` step, not by smoke.

### Manual Testing Steps:

1. Set decision ends 20, 5 and -2 days away; run the job; check the card and the digest.
2. Renew one date; the card entry disappears and a new set of stages starts.
3. Break the email key; check the failure badge; fix and rerun.

## Performance Considerations

The check scans the participant roster (tens of rows) four times a day.

## Migration Notes

Additive only. Existing dates inside a window will produce reminders on the first run after deploy (one digest). Roll forward only.

## Risks & Assumptions

- The adapter accepts a custom `main`; Phase 3 starts by proving it, with `pg_cron` + `pg_net` as the fallback.
- The cron time is UTC; reminders are computed on the Warsaw date, so a run just after midnight UTC may fall on either Warsaw day, which only shifts delivery by hours.
- One digest address (the admin's profile email); if the admin has no email, nothing is sent and the dashboard still shows the reminder.
- A long-expired, never-renewed date is reminded once (as expired) and then only appears on the dashboard.

## References

- Roadmap: `context/foundation/roadmap.md` (S-07), PRD FR-012, FR-013
- Seams: `participant_deadlines` migration (`supabase/migrations/20261024120000_create_rooms_and_participants.sql:49`), `src/lib/email.ts`, `src/lib/supabase-admin.ts`, `src/pages/dashboard.astro`
- Prior plan for patterns: `context/archive/2026-10-25-offline-safe-marks-and-moves/plan.md`

## Addendum (implementation)

- `reminderLabel(kind, dueDate, today)` has no `stage` argument: the text depends only on the kind and the days left.
- The local trigger for a scheduled run is `/cdn-cgi/handler/scheduled` (wrangler `--test-scheduled`), not `/__scheduled`; the README has the working steps.
- The job writes no `reminder_runs` heartbeat when its create or list step fails, so a broken checker shows the stale warning (review finding F1).

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — reminders, runs and functions

#### Automated

- [x] 1.1 Migration applies on a fresh reset: `npx supabase db reset` — 109b370
- [x] 1.2 Database tests pass: `npx supabase test db` — 109b370

#### Manual

- [x] 1.3 Migration only adds (no drop/rename or changed existing policy) — 109b370

### Phase 2: Reminder logic and job module

#### Automated

- [x] 2.1 Unit tests pass: `npm test` — fbadee2
- [x] 2.2 Lint and types pass: `npm run lint`, `npx astro check` — fbadee2

### Phase 3: Worker cron wiring

#### Automated

- [x] 3.1 Build, lint, types and tests pass: `npm run build`, `npm run lint`, `npx astro check`, `npm test` — d0e1ce3

#### Manual

- [x] 3.2 `npm run preview` still serves pages and API routes — d0e1ce3
- [x] 3.3 A scheduled invocation runs the job locally and a digest lands in Mailpit — d0e1ce3

### Phase 4: Dashboard card

#### Automated

- [x] 4.1 Lint, types, tests and build pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build` — 6b56bee

#### Manual

- [x] 4.2 The card shows a date inside the window; changing the date or archiving clears it — 6b56bee
- [x] 4.3 A broken email setting shows "e-mail nie wysłany" and clears after the fix — 6b56bee
- [x] 4.4 Caregivers see no card — 6b56bee

### Phase 5: Smoke, docs and production check

#### Automated

- [x] 5.1 All CI checks pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db` — 684b972
- [x] 5.2 Smoke passes: `npm run smoke` — 684b972

#### Manual

- [x] 5.3 In production the cron runs within 6 h, `reminder_runs` has a new row and a digest arrives — 684b972
- [x] 5.4 Switching off the Resend key shows "e-mail nie wysłany" on the dashboard — 684b972
