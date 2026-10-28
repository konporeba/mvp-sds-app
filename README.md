# 10x Astro Starter

![](./public/template.png)

A modern, opinionated starter template for building fast, accessible web applications.

## Tech Stack

- [Astro](https://astro.build/) v7 - Modern web framework with server-first rendering
- [React](https://react.dev/) v19 - UI library for interactive components
- [TypeScript](https://www.typescriptlang.org/) v6 - Type-safe JavaScript
- [Tailwind CSS](https://tailwindcss.com/) v4 - Utility-first CSS framework
- [Supabase](https://supabase.com/) - Authentication and backend-as-a-service
- [Cloudflare Workers](https://workers.cloudflare.com/) - Edge deployment runtime

## Prerequisites

- Node.js v22.14.0 (as specified in `.nvmrc`)
- npm (comes with Node.js)

## Getting Started

1. Clone the repository:

```bash
git clone https://github.com/przeprogramowani/10x-astro-starter.git
cd 10x-astro-starter
```

2. Install dependencies:

```bash
npm install
```

3. Set up Supabase and configure environment variables — see [Supabase Configuration](#supabase-configuration) below.

4. Create a `.dev.vars` file for local Cloudflare dev secrets:

```bash
cp .env.example .dev.vars
```

5. Run the development server:

```bash
npm run dev
```

## Available Scripts

- `npm run dev` - Start development server (Cloudflare workerd runtime)
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint with type-checked rules
- `npm run lint:fix` - Auto-fix ESLint issues
- `npm run format` - Run Prettier
- `npm run smoke` - Smoke test sign-in, the sign-up lock-down, the role guard and admin management (rooms, participants, caregiver accounts, the rotation plan) against a running server (`BASE_URL`, defaults to `http://localhost:4321`) — see [Smoke test](#smoke-test)
- `npm run create-admin -- <email>` - Create the single admin account — see [Creating the admin account](#creating-the-admin-account)
- `npm run reset-admin -- <email>` - Set a new password for the admin account, printed once
- `npx supabase test db` - Run the database (RLS) tests in `supabase/tests/database/`

## Project Structure

```md
.
├── src/
│ ├── layouts/ # Astro layouts
│ ├── pages/ # Astro pages
│ │ └── api/ # API endpoints
│ ├── components/ # UI components (Astro & React)
│ └── assets/ # Static assets
├── public/ # Public assets
├── wrangler.jsonc # Cloudflare Workers config
```

## Supabase Configuration

This project uses [Supabase](https://supabase.com/) for authentication. Environment variables are declared via Astro's `astro:env` schema and are treated as **server-only secrets** — they are never exposed to the client.

### First-time setup (local, no cloud project needed)

Requires [Docker](https://www.docker.com/) and ~7 GB RAM.

1. Create your `.env` file:

```bash
cp .env.example .env
```

2. Initialize the local Supabase project (creates a `supabase/` config folder):

```bash
npx supabase init
```

3. Start the local stack (downloads Docker images on first run):

```bash
npx supabase start
```

4. Copy the credentials printed by the CLI into your `.env` and `.dev.vars`. Both get the service-role key: the scripts read it from `.env`, the app from `.dev.vars` (to create caregiver accounts). `.dev.vars` also sends the app's email to the stack's Mailpit:

```
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_KEY=<anon key from CLI output>
SUPABASE_SERVICE_ROLE_KEY=<service_role key from CLI output>

# .dev.vars only
EMAIL_TRANSPORT=mailpit
MAILPIT_URL=http://127.0.0.1:54324
EMAIL_FROM=SDS <no-reply@sds.local>
```

Emails the app sends (such as a new caregiver's password) appear in Mailpit at `http://127.0.0.1:54324`.

5. To stop the stack when done:

```bash
npx supabase stop
```

The local Studio UI is available at `http://localhost:54323`.

**Which Supabase the app talks to.** `npm run dev` reads `.dev.vars`, falling back to `.env` only when `.dev.vars` is missing; shell environment variables are ignored. `npm run build` bakes `SUPABASE_URL`/`SUPABASE_KEY` from the environment or `.env` into `dist/server/.dev.vars`, which `npm run preview` then uses. Keep both files pointed at the local stack: local development, `npm run smoke` and `npm run create-admin` should never reach production by accident.

### Database

Schema changes live in `supabase/migrations/` and RLS tests in `supabase/tests/database/`:

```bash
npx supabase db reset   # recreate the local database and apply all migrations
npx supabase test db    # run the pgTAP tests
```

After changing `supabase/config.toml`, restart the stack (`npx supabase stop`, then `npx supabase start`); `db reset` does not reload auth settings.

### Roles and sign-up

There is no public sign-up. Every account has a row in `public.profiles` with a role: `admin` (exactly one) or `caregiver` (the default for new accounts). RLS policies call `public.is_admin()` for admin-only access.

Sign-up is disabled locally by `[auth] enable_signup = false` in `supabase/config.toml`. Leave `[auth.email] enable_signup = true`: despite its name it switches off the whole email provider, sign-in included.

### Production values

Production is the hosted Supabase project `qzovpuspoednlahbxrjp`. Its values never go into `.env` or `.dev.vars`. Keep them in `.env.production` (gitignored) and pass that file explicitly to the rare one-off script that needs production:

```
SUPABASE_URL=https://qzovpuspoednlahbxrjp.supabase.co
SUPABASE_KEY=<publishable key: Dashboard → Settings → API Keys>
```

```bash
node --env-file=.env.production scripts/create-admin.mjs <email>
```

The deployed app gets its values from the deploy pipeline, not from these files.

### Auth routes

| Route           | Description                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `/`             | Signed in: caregivers to `/workshop`, the admin to `/dashboard`; else sign-in                                                |
| `/auth/signin`  | Email/password sign-in form; afterwards the same redirect as `/`                                                             |
| `/dashboard`    | Signed-in users (redirects to `/auth/signin` if unauthenticated)                                                             |
| `/workshop`     | The caregiver's own workshop; the admin is redirected to `/dashboard`                                                        |
| `/participants` | Signed-in users: participants with their group and this week's workshop; `/participants/[id]` shows a participant's rotation |
| `/admin`        | Admin only; caregivers are redirected to `/dashboard`, `/api/admin/*` returns 403                                            |

Route protection is handled in `src/middleware.ts`: `PROTECTED_ROUTES` require a signed-in user with a role, `ADMIN_ROUTES` require the admin. A signed-in user without a profile is signed out.

### Plan zajęć (group rotation)

The facility plans its year as a rotation: participants belong to groups (I A … III B), and each week every group spends the whole week in one workshop. The admin keeps it in the app:

- `/admin/groups`: the groups (add, rename, delete while unused). Each participant gets one group on the participant form.
- `/admin/schedule`: the plan as a grid, with weeks I–VI (more can be added) as rows and the workshops taking part as columns. Each cell holds the group that spends that week there; a group can have only one workshop per week. A workshop in the plan can't be archived until it is removed from the plan.
- **The current week moves on by itself** every Monday (Warsaw time), wrapping from the last week back to week I, and keeps counting through closures. The admin sets it once on `/admin/schedule` and corrects it there only if the rotation should shift (for example after a break). `public.current_rotation_week()` counts it from the anchor in `rotation_state` ("week N started on Monday D"); setting the week re-anchors it to this Monday, and adding or removing a week keeps today's week. While no week is set, the plan page and the Pulpit show a reminder.

A participant's workshop for the day is their group's cell in the current week. Physiotherapy and psychology sessions are not part of the plan: they happen daily by appointment, and S-05 will record them as moves. `participants.home_room_id` from S-01 is deprecated and no longer read or written.

### Creating the admin account

The admin account is created once per environment by the developer:

```bash
npm run create-admin -- natalia@example.com
```

It needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (from `.env` or the environment; for the local stack the key is `SERVICE_ROLE_KEY` in `npx supabase status -o env`). It refuses to run if an admin already exists or the email is taken, and prints a generated password once — hand it to the admin in person.

If the admin's password is lost, nobody can reset it in the app. Set a new one with `npm run reset-admin -- <admin's email>` (production: `node --env-file=.env.production scripts/reset-admin.mjs <admin's email>`, with the service-role key added to `.env.production` only for the run, as in step 3 of [Hosted Supabase setup](#hosted-supabase-setup)). It changes nothing unless the email is the admin's, and prints the new password once.

Caregiver accounts are created by the admin in the app (**Konta**), not with a script: the app generates the password and emails it to the caregiver (see [Email (Resend)](#email-resend)). The service-role key bypasses RLS; in the app only `src/lib/supabase-admin.ts` reads it, to create, update the password of and delete auth users.

To reset a caregiver's password (a lost phone, a departing caregiver) the admin opens the account and confirms **Zresetuj hasło**: the app sets a new generated password, ends the caregiver's sessions (`public.end_user_sessions`) and emails the password. The app rejects the old session on the next request, but Supabase's REST API accepts an access token it has already issued until it expires (`jwt_expiry`, 1 hour by default), so a stolen phone can still call it directly for that long. This is accepted; shorten `jwt_expiry` if it ever matters. If the email fails the password is already changed: the admin resets again.

### Hosted Supabase setup

Do these in order when provisioning a hosted project, so nobody can sign up in between:

1. Dashboard → **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up" (keep the Email provider enabled).
2. Apply the migrations: the deploy job does this on every merge to `main` (see [Deployment](#deployment)). Before the very first push, delete any account in Authentication → Users that isn't a known staff member: the roles migration gives every existing user a caregiver profile.
3. Create the admin: add `SUPABASE_SERVICE_ROLE_KEY=<secret key>` (Dashboard → Settings → API Keys) to `.env.production`, run `node --env-file=.env.production scripts/create-admin.mjs <admin's email>`, then remove the key from `.env.production` again. Don't pass the key inline on the command line, where it stays in shell history.
4. Hand the printed password to the admin.

## Deployment

Production runs on [Cloudflare Workers](https://workers.cloudflare.com/) as the Worker `sds` (`https://sds.<account-subdomain>.workers.dev`), backed by the hosted Supabase project `qzovpuspoednlahbxrjp`. Nobody deploys by hand: every push to `main` runs the `deploy` job in `.github/workflows/ci.yml` once `ci` and `smoke` pass. Deploys run one at a time, in this order:

1. **Check configuration**: fails fast and names any missing secret or variable.
2. **Migrations**: `supabase link` + `supabase db push` to the production database.
3. **Build**: `npm run build` (no secrets needed).
4. **Deploy**: `wrangler deploy --secrets-file`, so the code and its secrets (`SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`) go live together.
5. **Check**: `SMOKE_MODE=read-only npm run smoke` against the production URL (anonymous requests only; no data is created).

Any failed step turns the run red and GitHub emails you. Pull requests never deploy.

Migrations go live **before** the code, so a migration must keep working with the code that is already running: add columns and tables first, and remove or rename them only in a later deploy.

### Production environment

The `deploy` job reads these from the GitHub environment **`production`** (repo → Settings → Environments):

| Name                        | Kind     | Where to get it                                                                                                  |
| --------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`      | secret   | Cloudflare → My Profile → API Tokens → Create Token → template "Edit Cloudflare Workers"                         |
| `CLOUDFLARE_ACCOUNT_ID`     | variable | Cloudflare → Workers & Pages → Account ID (right-hand panel)                                                     |
| `SUPABASE_ACCESS_TOKEN`     | secret   | Supabase → Account → Access Tokens, logged in as the account that owns `qzovpuspoednlahbxrjp`                    |
| `SUPABASE_DB_PASSWORD`      | secret   | The project's database password (Project Settings → Database; reset it there if unknown)                         |
| `SUPABASE_PROJECT_REF`      | variable | `qzovpuspoednlahbxrjp`                                                                                           |
| `SUPABASE_URL`              | secret   | `https://qzovpuspoednlahbxrjp.supabase.co`                                                                       |
| `SUPABASE_KEY`              | secret   | The project's publishable key (Project Settings → API Keys)                                                      |
| `SUPABASE_SERVICE_ROLE_KEY` | secret   | The project's secret key (Project Settings → API Keys → Secret keys); bypasses RLS, used only to create accounts |
| `RESEND_API_KEY`            | secret   | Resend → API Keys, with sending access only (see [Email (Resend)](#email-resend))                                |
| `EMAIL_FROM`                | secret   | The sender, on the verified Resend domain, e.g. `SDS <no-reply@mail.example.org>`                                |
| `PRODUCTION_URL`            | variable | `https://sds.<account-subdomain>.workers.dev`, no trailing slash (Cloudflare → Workers & Pages → your subdomain) |

The Cloudflare account needs a `workers.dev` subdomain registered (Workers & Pages → Overview) before the first deploy.

Set secrets from your own terminal so their values never land in a file or shell history: `gh secret set <NAME> --env production` prompts for the value.

### Email (Resend)

New caregivers get their password by email. Production sends it through [Resend](https://resend.com); locally and in CI it goes to the Supabase stack's Mailpit instead (`EMAIL_TRANSPORT=mailpit`), and production never sets `EMAIL_TRANSPORT` or `MAILPIT_URL`.

1. Create a Resend account and add a sending domain you control (Domains → Add Domain), e.g. `mail.example.org`.
2. Add the DNS records Resend lists (SPF and DKIM) at your DNS provider and wait until the domain shows **Verified**. A DMARC record (`_dmarc` TXT `v=DMARC1; p=none;`) also helps keep the mail out of spam.
3. API Keys → Create API Key with **Sending access**, limited to that domain. Store it as the `RESEND_API_KEY` secret.
4. Store the sender, an address on that domain, as `EMAIL_FROM`, e.g. `SDS <no-reply@mail.example.org>`.

Until all of `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` and `EMAIL_FROM` are set, the deploy job stops at its configuration check. If an email cannot be sent, the account is not created (the auth user is rolled back) and the admin sees an error, so a caregiver is never left without their password. Sending gives up after 10 seconds. If an account is still left behind without its email (after `account_rollback_failed`, or if the admin closed the page mid-request), creating it again says the address already exists: delete that user in Supabase → Authentication → Users, then create the account again.

### Logs

Cloudflare → Workers & Pages → `sds` → **Logs** shows every request. Server code writes unexpected failures as JSON lines via `logError` (`src/lib/log.ts`), so you can filter on `event`: `role_lookup_failed`, `profile_missing`, `get_user_failed`, `signin_failed`, `signout_failed`, `workshop_lookup_failed`; account creation and password reset log `account_admin_check_failed`, `account_create_failed`, `account_not_configured`, `account_email_failed`, `account_rollback_failed` (an auth user may be left behind: delete it in Supabase → Authentication → Users), a reset also `password_reset_failed`, `password_reset_sessions_failed`, `password_reset_email_failed`, and email sending `email_send_failed`, `email_not_configured`. Wrong passwords are not logged, and no line contains an email, password or token.

### Rollback

To put the previous Worker version back:

```bash
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler rollback
```

This rolls back **code only**. Migrations already applied stay in place; fix a bad migration forward with a new one.

## Monthly attendance totals

**Frekwencja** (`/admin/attendance?month=YYYY-MM`, admin only) lists each participant's days marked present and absent in a calendar month (Warsaw days), grouped by the participant's current group; the default is the current month, shown up to today. A day counts as attended when its mark is "present": the room stored on the mark is the participant's own workshop by construction, so marks synced late count on the day they were tapped. Active participants are always listed (with zeros); archived ones only in months where they have marks. The counting is done by `public.monthly_attendance_totals(date)`, which refuses everyone but the admin and runs with the caller's rights.

## Offline use

A caregiver can keep marking attendance and moving participants without a connection. Each tap is stored on the device (IndexedDB) with its tap time and sent in order when the connection returns; the screen shows how many changes are waiting and lists the ones the server refused ("Nie zapisano"). A service worker (`public/sw.js`) opens `/workshop/<id>` and `/participants` offline after one online visit and is only registered in production builds (`npm run build && npm run preview`). Signing out clears the cached pages and lists but keeps the queue. Taps older than 3 days are refused; the newest tap time wins when devices disagree. Changes only send while the app is open (iOS has no background sync).

Device checklist (iOS and Android tablets, production):

1. Open a workshop and `/participants` online, switch on airplane mode, mark and move a few participants, close the browser, reopen it: the changes are still marked as waiting.
2. Switch airplane mode off: the banner reads "Wszystko zapisane" and a second device shows the changes.
3. Set the tablet clock one hour off, move a participant: ordering against another device stays sensible. Set it a day ahead: the tap is stored with the server's time, not the future.

## Calendar

The admin adds events at `/admin/calendar` (title, date, optional start and end time, optional note); every signed-in user sees them at `/calendar`: upcoming events grouped by day, plus the last 30 days under "Starsze". Caregivers get a dot on the "Kalendarz" item and a card on the dashboard while events announced since they last opened the calendar are waiting.

What is announced is decided by a database trigger on `calendar_events`: an event created for today or later, and a change of date or time to today or later (shown as "zmieniono termin"). Editing only the title or note, deleting, and dating an event in the past announce nothing. The request that saves an announced event emails every account except the author, one message each, and records the result on the event; the admin's list shows "e-mail wysłany" or "e-mail nie wysłany (K)" with a "Wyślij ponownie" button (a resend emails everyone again). There is no automatic retry and the calendar is online-only.

## Reminders

The admin is reminded about decisions and plan evaluations on the dashboard and by email: one month before a participant's `decision_end` / `plan_evaluation_due`, and again one week before if the date has not been changed. Entering a new date restarts the reminders. A date entered when a stage is already past gets only the latest stage (a past date reads "wygasła").

A Cloudflare cron (`triggers.crons` in `wrangler.jsonc`, every 6 hours) runs `scheduled()` in `src/worker.ts`, which calls `runReminderJob()`: `run_deadline_reminders()` creates the due reminders, one digest email goes to the admin's profile address, and `record_reminder_run()` writes the heartbeat. Unsent emails are retried on every run. The dashboard shows "e-mail nie wysłany" and, when no run finished for 36 h, "Sprawdzanie przypomnień nie działa".

Run it by hand against the local stack (needs the built Worker and your `.dev.vars` next to it):

```bash
npm run build
cp .dev.vars dist/server/.dev.vars
npx wrangler dev -c dist/server/wrangler.json --test-scheduled
curl "http://localhost:8787/cdn-cgi/handler/scheduled"   # use the port wrangler prints
```

Check production with `select * from reminder_runs order by id desc limit 5` (Supabase SQL editor) and the Cloudflare dashboard (Workers → sds → Settings → Triggers). The first run after a deploy reminds about every date already inside a window, in one email.

## Smoke test

`scripts/smoke.mjs` is a dependency-free Node script that checks over HTTP that sign-up is gone (app routes and Supabase itself), sign-in validates input, caregivers land on `/workshop` and are kept out of `/admin`, the admin manages rooms, participants, caregiver accounts and the rotation plan, a caregiver sees each participant's workshop for the week, and an account without a profile is signed out. The schedule steps append their own workshops to an existing plan and remove them again, restoring the current week. The account steps create a caregiver through the app, read the emailed password from Mailpit (`MAILPIT_URL`, default `http://127.0.0.1:54324`) and sign in with it, so the server must send its email there (`EMAIL_TRANSPORT=mailpit` in `.dev.vars`). Run it against the dev server or the production preview:

```bash
npm run dev            # or: npm run build && npm run preview
BASE_URL=http://localhost:4321 npm run smoke
```

It needs `SUPABASE_URL`, `SUPABASE_KEY` and `SUPABASE_SERVICE_ROLE_KEY` for the same Supabase the server uses (from `.env` or the environment). It creates throwaway users through the Admin API and deletes them, their rooms and participants, and the account email at the end. Because only one admin may exist, the admin steps are reported as `SKIP` when an admin is already present (never in CI, which starts from a fresh database).

`SMOKE_MODE=read-only` runs only the anonymous checks (redirects, sign-up lock-down, input validation). It needs just `SUPABASE_URL` and `SUPABASE_KEY` and creates no users, which makes it safe against production:

```bash
SMOKE_MODE=read-only BASE_URL=https://<production-url> SUPABASE_URL=… SUPABASE_KEY=… npm run smoke
```

> **Note:** this script exists primarily to guard the development of the starter itself — it is a fast sanity check that dependency upgrades did not break the build, the Cloudflare adapter or the Supabase auth flow. It is **not** a substitute for a real test suite. Once you build your own product on top of this starter, add proper tests (unit, integration, end-to-end) suited to your application.

## CI

GitHub Actions runs these jobs on every push and PR to `main`:

- **ci** — lint, `astro check` and build. No secrets required.
- **smoke** — starts a local Supabase via the Supabase CLI (with Mailpit), runs the database tests (`supabase test db`), builds, serves the production preview on the Cloudflare runtime and runs `npm run smoke` against it. No secrets required: the preview gets the throwaway stack's own service-role key and sends email to its Mailpit.
- **preflight** — manual runs from `main` only (Actions → CI → Run workflow): a read-only check of the `production` environment. It runs `wrangler whoami` (Cloudflare token and account), `supabase link` and `supabase migration list` (Supabase token and DB password), and shows which migrations the next deploy will apply. It changes nothing, and `deployment: false` keeps it out of the deployment history.
- **deploy** — pushes to `main` only, after `ci` and `smoke` pass: deploys to production (see [Deployment](#deployment)). Skipped on pull requests.

The `production` environment's deployment-branch policy allows only `main`, so pull-request runs never receive production secrets.

## License

MIT
