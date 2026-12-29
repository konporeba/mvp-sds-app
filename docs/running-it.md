# Running it

[← Back to the README](../README.md)

**On this page:** [Setting up](#setting-up) · [Starting](#starting) · [Commands](#commands) · [Database](#database) · [Roles and sign-up](#roles-and-sign-up) · [The admin account](#creating-the-admin-account) · [Reminders by hand](#reminders-by-hand) · [Smoke test](#smoke-test)

## Setting up

Everything runs on your own computer, with no cloud project. You need the Node.js version in `.nvmrc`.

```bash
git clone https://github.com/konporeba/mvp-sds-app.git
cd mvp-sds-app
npm install
```

Then the database, sign-in and a test mailbox, which come from a local [Supabase](https://supabase.com/).

Requires [Docker](https://www.docker.com/) and ~7 GB RAM.

1. Create your `.env` and `.dev.vars` files:

```bash
cp .env.example .env
cp .env.example .dev.vars
```

2. Start the local stack (downloads Docker images on first run):

```bash
npx supabase start
```

3. Copy the credentials printed by the CLI into your `.env` and `.dev.vars`. Both get the service-role key: the scripts read it from `.env`, the app from `.dev.vars` (to create caregiver accounts). `.dev.vars` also sends the app's email to the stack's Mailpit:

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

4. To stop the stack when done:

```bash
npx supabase stop
```

The local Studio UI is available at `http://localhost:54323`.

**Which Supabase the app talks to.** `npm run dev` reads `.dev.vars`, falling back to `.env` only when `.dev.vars` is missing; shell environment variables are ignored. `npm run build` bakes `SUPABASE_URL`/`SUPABASE_KEY` from the environment or `.env` into `dist/server/.dev.vars`, which `npm run preview` then uses. Keep both files pointed at the local stack: local development, `npm run smoke` and `npm run create-admin` should never reach production by accident.

## Starting

```bash
npm run create-admin -- admin@example.com   # once; prints the password
npm run dev
```

Sign in at the address it prints. The dashboard then lists the first steps: rooms, groups, the plan, participants and accounts.

## Commands

- `npm run dev` - Start development server (Cloudflare workerd runtime)
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint with type-checked rules
- `npm run lint:fix` - Auto-fix ESLint issues
- `npm run format` - Run Prettier
- `npm test` - Run the unit tests
- `npm run smoke` - Smoke test sign-in, the sign-up lock-down, the role guard and admin management (rooms, participants, caregiver accounts, the rotation plan) against a running server (`BASE_URL`, defaults to `http://localhost:4321`) — see [Smoke test](#smoke-test)
- `npm run create-admin -- <email>` - Create the single admin account — see [Creating the admin account](#creating-the-admin-account)
- `npm run reset-admin -- <email>` - Set a new password for the admin account, printed once
- `npx supabase test db` - Run the database (RLS) tests in `supabase/tests/database/`

## Database

Schema changes live in `supabase/migrations/` and RLS tests in `supabase/tests/database/`:

```bash
npx supabase db reset   # recreate the local database and apply all migrations
npx supabase test db    # run the pgTAP tests
```

After changing `supabase/config.toml`, restart the stack (`npx supabase stop`, then `npx supabase start`); `db reset` does not reload auth settings.

## Roles and sign-up

There is no public sign-up. Every account has a row in `public.profiles` with a role: `admin` (exactly one) or `caregiver` (the default for new accounts). RLS policies call `public.is_admin()` for admin-only access.

Sign-up is disabled locally by `[auth] enable_signup = false` in `supabase/config.toml`. Leave `[auth.email] enable_signup = true`: despite its name it switches off the whole email provider, sign-in included.

## Creating the admin account

The admin account is created once per environment by the developer:

```bash
npm run create-admin -- admin@example.com
```

It needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (from `.env` or the environment; for the local stack the key is `SERVICE_ROLE_KEY` in `npx supabase status -o env`). It refuses to run if an admin already exists or the email is taken, and prints a generated password once — hand it to the admin in person.

If the admin's password is lost, nobody can reset it in the app. Set a new one with `npm run reset-admin -- <admin's email>` (production: `node --env-file=.env.production scripts/reset-admin.mjs <admin's email>`, with the service-role key added to `.env.production` only for the run, as in step 3 of [Hosted Supabase setup](deployment.md#hosted-supabase-setup)). It changes nothing unless the email is the admin's, and prints the new password once.

Caregiver accounts are created by the admin in the app (**Konta**), not with a script: the app generates the password and emails it to the caregiver (see [Email (Resend)](deployment.md#email-resend)). The service-role key bypasses RLS; in the app only `src/lib/supabase-admin.ts` reads it, to create, update the password of and delete auth users.

To reset a caregiver's password (a lost phone, a departing caregiver) the admin opens the account and confirms **Zresetuj hasło**: the app sets a new generated password, ends the caregiver's sessions (`public.end_user_sessions`) and emails the password. The app rejects the old session on the next request, but Supabase's REST API accepts an access token it has already issued until it expires (`jwt_expiry`, 1 hour by default), so a stolen phone can still call it directly for that long. This is accepted; shorten `jwt_expiry` if it ever matters. If the email fails the password is already changed: the admin resets again.

## Reminders by hand

Runs the check for deadlines against the local stack. It needs the built Worker and your `.dev.vars` next to it.

```bash
npm run build
cp .dev.vars dist/server/.dev.vars
npx wrangler dev -c dist/server/wrangler.json --test-scheduled
curl "http://localhost:8787/cdn-cgi/handler/scheduled"   # use the port wrangler prints
```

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
