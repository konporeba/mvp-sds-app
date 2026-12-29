# Decision and Plan-Evaluation Reminders — Plan Brief

> Full plan: `context/changes/deadline-reminders/plan.md`

## What & Why

The manager must never miss a decision renewal or a six-monthly plan evaluation (PRD FR-012, FR-013). The app notifies her in the app and by email one month before each date, and again one week before if the date has not been changed. Entering a new date restarts the reminders.

## Starting Point

`participant_deadlines` holds `decision_end` and `plan_evaluation_due` (admin-only by RLS), and `sendEmail` works through Resend/Mailpit. There is no scheduler, no notification store and no dashboard surface for reminders.

## Desired End State

Every 6 hours a Cloudflare cron creates the due reminders and emails the manager one digest. The dashboard lists open reminders, shows "e-mail nie wysłany" for failed sends, and warns when the checker has not run for 36 h. Changing a date or archiving a participant clears its reminders.

## Key Decisions Made

| Decision         | Choice                                                            | Why                                               |
| ---------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| Scheduler        | Cloudflare cron every 6 h, custom `src/worker.ts`                 | Same deploy as the app; retries heal the same day |
| Data access      | Security-definer SQL functions, executable by `service_role` only | Dates stay behind admin-only RLS                  |
| Service-role use | One new module, RPC calls only (lint-enforced)                    | Keeps the "no data queries" rule in spirit        |
| Late date        | Latest due stage only; skipped stage is recorded                  | One clear message, nothing lost                   |
| Past date        | Week stage worded as expired                                      | A date that expired yesterday still warns         |
| Renewal          | Any change of the date restarts both stages                       | Matches the PRD, no extra field                   |
| In-app           | Dashboard card, clears itself, no dismiss                         | A reminder cannot be hidden without acting        |
| Email            | One digest per run to the admin                                   | No flood on first run or bulk entry               |
| Checkability     | Per-reminder sent/failed state, retries, 36 h heartbeat warning   | "Sends must be checkable"                         |
| Testing          | Clock parameter in SQL, pgTAP, Vitest, smoke via RPC              | Deterministic; no real cron in CI                 |

## Scope

**In scope:** reminder store and rules in SQL, job and digest, cron wiring, dashboard card, smoke and docs.
**Out of scope:** caregiver notifications, snooze/dismiss, SMS/push, an HTTP trigger endpoint, links in the email, calendar events (S-08).

## Architecture / Approach

`scheduled` → `runReminderJob()` → RPC `run_deadline_reminders` (create) → RPC `pending_reminder_emails` → `sendEmail` digest → RPC `record_reminder_email` / `record_reminder_run`. The dashboard reads the `open_deadline_reminders` view with the admin's own session.

## Phases at a Glance

| Phase                      | What it delivers                           | Key risk                                     |
| -------------------------- | ------------------------------------------ | -------------------------------------------- |
| 1. Database                | Tables, view, four functions, pgTAP        | Date edge cases (late, past, calendar month) |
| 2. Logic and job           | Digest helpers, job module, lint exception | Widening the service-role rule               |
| 3. Worker cron             | `src/worker.ts`, `wrangler.jsonc` triggers | Adapter may not accept a custom `main`       |
| 4. Dashboard card          | Open reminders, failure and stale warnings | Wrong "open" semantics after renewal         |
| 5. Smoke, docs, production | Smoke, README, real cron run               | Email path only checked manually             |

**Prerequisites:** S-01, S-02 (done). **Estimated effort:** ~3-4 sessions across 5 phases.

## Open Risks & Assumptions

- The adapter accepts a custom `main`; Phase 3 proves it first, with `pg_cron` + `pg_net` as the fallback.
- One recipient: the admin's profile email.
- The first run after deploy reminds for every date already in a window (one digest).

## Success Criteria (Summary)

- A decision ending in 20 days shows on the dashboard and arrives in one email; changing the date clears it.
- A broken email setting or a stopped cron is visible on the dashboard.
- pgTAP, Vitest and smoke pass; the production cron runs within 6 h of deploy.
