# Repository Guidelines

SDS: attendance, participant locations, decision reminders and a shared calendar for a single day-support facility. Product requirements: `context/foundation/prd.md`.

## Hard rules

- **Participant data**: only first/last name, decision dates and plan evaluation dates, plus a group; no health, address or contact fields. Decision and plan dates live in `participant_deadlines`, readable by the admin only.
- **No public sign-up**: only the admin creates accounts (password emailed to the user's chosen address); no sign-up page or endpoint for unauthenticated users.
- **Roles**: one admin; caregivers. Admin-only: create/edit participants, rooms, schedules and calendar events; create, delete accounts; reset passwords. Caregivers: mark attendance, move participants between rooms, view. Everyone sets their own first/last name ("Moje konto", `/account`) only through `update_own_name()` and changes their own password there (current one required, `/api/account/password`); the profiles UPDATE policy stays admin-only. Enforce in RLS policies, not only the UI.
- **Offline-safe marks**: attendance marks and moves recorded offline must never be lost; deliver them when the connection returns. Every tap goes through the on-device queue (`src/lib/offline-queue.ts`, IndexedDB) and carries `tappedAt` (device clock) and, for moves, a `clientId`; the server clamps a future `tappedAt` to now and refuses taps older than 3 Warsaw days. `public/sw.js` lets the Obecność hub (`/workshop`), the room screens (`/workshop/<id>`) and the overview open offline; it must never cache anything but those pages, `GET /api/attendance`, `GET /api/locations` and static assets.
- **Where a participant belongs**: their group's cell in the current rotation week (`rotation_slots` + the week from `current_rotation_week()`, which counts on every Warsaw Monday from the anchor in `rotation_state` and never pauses; the admin only sets or corrects it, and every write of `current_week` re-anchors); a move overrides it for today (see Participant moves); specialists are moves, not plan entries. `participants.home_room_id` is deprecated: don't read or write it.
- **Attendance marks**: one row per participant per day in `attendance_marks`, written only through `set_attendance` (today) or `set_attendance_at` (a queued tap, today or up to 3 days back; the later tap wins, a clear never deletes a newer mark), which are security definer and check the caller themselves (the table has no write grant for any API role), in the participant's current rotation workshop. The stored `room_id` is the participant's "own workshop" for monthly totals. An absent mark carries its type in `absence_reason` (`sick` / `excused` / `other`: "Chorobowe", "Usprawiedliwione", "Inne"); the UI requires one (✕ opens the types), the database keeps it null on present marks and accepts a missing one (taps queued before types existed must not be lost). A general hall (`rooms.kind = 'general'`, labelled "Zajęcia wspólne"; the admin names it, e.g. "Sala Ogólna") lists every active participant at `/workshop/<id>`; it is where the day's check happens (the hub at `/workshop` shows it first, and only it offers "Pozostali obecni", which queues a present tap for everyone unmarked); its marks are still sent with each participant's own workshop, never the hall, and a hall is never in the rotation plan, a caregiver's workshop or the move picker. Activities outside the facility (`rooms.kind = 'outside'`, labelled "Zajęcia poza ŚDS", e.g. "Basen") are a move target; their `/workshop/<id>` lists everyone whose newest move today put them there, marks again go to each participant's own workshop, and such a room is never in the rotation plan or a caregiver's workshop.
- **Participant moves**: where a participant is today is their newest row in the append-only `participant_moves` log (latest `tapped_at`, then highest `id`; a null room means back to the plan), else their group's workshop. Moves are only inserted, for the day of the tap (today or up to 3 days back, Warsaw) and as yourself; never updated or deleted. Attendance marks stay in the participant's own workshop whatever the moves say. `src/lib/location.ts` is the one place that resolves a location; absent beats away beats present beats unmarked.
- **Deadline reminders**: `deadline_reminders` rows are created only by `run_deadline_reminders()` (month stage from one calendar month before the date, week stage from 7 days before; when both are past only the week stage is sent, the month stage is stored as skipped). A reminder is open while its `due_date` is still the participant's current date, so changing a date restarts the reminders and archiving closes them. Admin-only by RLS; the job functions are executable by `service_role` only.
- **Calendar**: events live in `calendar_events` (everyone reads, only the admin writes); the announce columns (`announced_at`, `announced_by`, `announce_kind`) are set only by the trigger, never by the client. An event is announced when created for today or later and when its date or time changes to today or later; a title/note edit, a delete or a past date announces nothing. An event is new for a user when announced after their `calendar_seen.seen_at` (or profile creation), by someone else, and not yet past (`new_calendar_events`). The saving request emails every account except the author and records `notified_at` / `email_failed`.
- **Single facility**: do not add facility or tenant scoping to tables or routes.
- **Tailwind**: merge conditional classes with `cn()` from `@/lib/utils`; never concatenate class strings.
- **API routes**: use uppercase `GET`, `POST` exports; validate input with zod.
- **Migrations**: `supabase/migrations/YYYYMMDDHHmmss_short_description.sql`; enable RLS on every new table with per-operation, per-role policies. Supabase grants new tables everything (incl. TRUNCATE, which ignores RLS) to `anon`/`authenticated`: `revoke all` from both, grant back only what the policies cover, and assert in pgTAP that truncate fails. CI pushes migrations to production **before** deploying the code, so a migration must keep working with the currently deployed code: expand first (add), contract (drop/rename) only in a later deploy. Tables that reference `participants` or `rooms` use `on delete restrict`, so deleting a record that is in use fails instead of erasing history.
- **React**: no Next.js directives (`"use client"` etc.); hooks go in `src/components/hooks/`.

## Commands

Scripts: @package.json. Before pushing, run the CI checks: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db`. `npm run smoke` needs a running server (`BASE_URL`) plus `SUPABASE_URL`, `SUPABASE_KEY` and `SUPABASE_SERVICE_ROLE_KEY` for the same Supabase, and the server sending email to that stack's Mailpit (it reads the emailed password back). `npm run create-admin -- <email>` creates the single admin account; `npm run reset-admin -- <email>` sets a new password for it.

Pre-commit hooks (husky + lint-staged) are inactive in a fresh clone; run `npx husky` once.

## Project structure

Astro 7 SSR (`output: "server"`) + React 19 islands, Tailwind 4, Supabase, shadcn/ui on Cloudflare Workers.

- `src/worker.ts` is the Worker entrypoint (`wrangler.jsonc` `main`): the Astro `fetch` plus the cron that runs the deadline reminder job.
- `src/pages/` routes and `api/` endpoints; `src/lib/` clients and helpers (business logic in `src/lib/services/`); shared types in `src/types.ts`.
- Server code logs unexpected failures with `logError(event, details)` from `@/lib/log` (JSON lines for Cloudflare Workers Logs); never log emails, passwords or tokens.
- shadcn components ("new-york") in `src/components/ui/`, added with `npx shadcn@latest add <name>`. Use Astro components unless the UI needs interactivity, then React.
- Auth: `src/middleware.ts` guards `PROTECTED_ROUTES` and `ADMIN_ROUTES` and sets `Astro.locals.role`; `src/lib/supabase.ts` is the cookie-based SSR client.
- Roles live in `public.profiles.role` (`admin` | `caregiver`). Admin-only RLS policies call `(select public.is_admin())`; admin-only routes go under `/admin` and `/api/admin`.
- `context/foundation/`: PRD and tech stack; `context/changes/<change-id>/`: per-change plans.

## Testing

Pure logic is unit-tested with Vitest (`npm test`, files `src/**/*.test.ts`; `src/lib/location.test.ts` covers the location rule). RLS policies are tested with pgTAP in `supabase/tests/database/` (`npx supabase test db`); attendance rules are in `attendance_rls.test.sql`, move rules in `moves_rls.test.sql`. `npm run smoke` covers sign-in, the sign-up lock-down, the role guard, the attendance flow (`/api/attendance`) and the move flow (`/api/moves`, `/api/locations`) over HTTP, and asserts that a move reaches a Realtime subscriber in under 5 s, so the Supabase stack must run Realtime (CI does). The live screens use Realtime only as a signal to refetch.

## Commits & pull requests

Imperative, sentence-case subjects without type prefixes (e.g. `Scaffold SDS from 10x Astro Starter`). PRs target `main`.

## Environment & CI

- Node version: @.nvmrc. Setup and deploy: `README.md`. Cloudflare local secrets go in `.dev.vars`; `npm run dev` prefers it over `.env` and ignores shell env vars, and `npm run preview` uses the values baked in at build time.
- `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS. In the app only `src/lib/supabase-admin.ts` reads it, and only `src/lib/services/accounts.ts` (to create and delete auth users) and `src/lib/services/reminder-job.ts` (to call the four reminder functions through `rpc()`, never a table query) may import that module (lint enforces it); never use it for data queries. Locally it goes in `.dev.vars` as the stack's secret key; in production it is a Worker secret.
- Email goes through `sendEmail` in `@/lib/email`. Locally and in CI it lands in the stack's Mailpit (`EMAIL_TRANSPORT=mailpit`, `MAILPIT_URL=http://127.0.0.1:54324`, viewable in the browser); production always uses Resend and never sets those two.
- After editing `supabase/config.toml`, restart the stack (`npx supabase stop` + `start`); `db reset` does not reload auth settings.
- Local `.env`/`.dev.vars` point at the local Supabase stack; production values live in `.env.production` and are only passed explicitly (`node --env-file=.env.production …`).
- `.github/workflows/ci.yml` runs lint, `astro check`, build, the database tests and the smoke test on pushes and PRs to `main`. On pushes to `main` it then deploys to production (job `deploy`, GitHub environment `production`): `supabase db push`, `wrangler deploy --secrets-file`, read-only smoke against `PRODUCTION_URL`. The `production` environment releases its secrets to `main` only; a read-only `preflight` job, run by hand from `main` (`workflow_dispatch`), checks the production tokens and lists pending migrations. See README "Deployment".
