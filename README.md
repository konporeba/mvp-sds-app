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
- `npm run smoke` - Smoke test sign-in, the sign-up lock-down and the role guard against a running server (`BASE_URL`, defaults to `http://localhost:4321`) — see [Smoke test](#smoke-test)
- `npm run create-admin -- <email>` - Create the single admin account — see [Creating the admin account](#creating-the-admin-account)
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

4. Copy the credentials printed by the CLI into your `.env` and `.dev.vars` (`.env` also gets the service-role key, which the scripts need; `.dev.vars` must not):

```
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_KEY=<anon key from CLI output>
SUPABASE_SERVICE_ROLE_KEY=<service_role key from CLI output>   # .env only
```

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

| Route          | Description                                                                       |
| -------------- | --------------------------------------------------------------------------------- |
| `/`            | Redirects to `/dashboard` when signed in, otherwise to `/auth/signin`             |
| `/auth/signin` | Email/password sign-in form                                                       |
| `/dashboard`   | Signed-in users (redirects to `/auth/signin` if unauthenticated)                  |
| `/admin`       | Admin only; caregivers are redirected to `/dashboard`, `/api/admin/*` returns 403 |

Route protection is handled in `src/middleware.ts`: `PROTECTED_ROUTES` require a signed-in user with a role, `ADMIN_ROUTES` require the admin. A signed-in user without a profile is signed out.

### Creating the admin account

The admin account is created once per environment by the developer:

```bash
npm run create-admin -- natalia@example.com
```

It needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (from `.env` or the environment; for the local stack the key is `SERVICE_ROLE_KEY` in `npx supabase status -o env`). It refuses to run if an admin already exists or the email is taken, and prints a generated password once — hand it to the admin in person. The service-role key bypasses RLS: keep it out of `.dev.vars` and the `astro:env` schema.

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
4. **Deploy**: `wrangler deploy --secrets-file`, so the code and its `SUPABASE_URL`/`SUPABASE_KEY` go live together.
5. **Check**: `SMOKE_MODE=read-only npm run smoke` against the production URL (anonymous requests only; no data is created).

Any failed step turns the run red and GitHub emails you. Pull requests never deploy.

Migrations go live **before** the code, so a migration must keep working with the code that is already running: add columns and tables first, and remove or rename them only in a later deploy.

### Production environment

The `deploy` job reads these from the GitHub environment **`production`** (repo → Settings → Environments):

| Name                    | Kind     | Where to get it                                                                                                  |
| ----------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | secret   | Cloudflare → My Profile → API Tokens → Create Token → template "Edit Cloudflare Workers"                         |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Cloudflare → Workers & Pages → Account ID (right-hand panel)                                                     |
| `SUPABASE_ACCESS_TOKEN` | secret   | Supabase → Account → Access Tokens, logged in as the account that owns `qzovpuspoednlahbxrjp`                    |
| `SUPABASE_DB_PASSWORD`  | secret   | The project's database password (Project Settings → Database; reset it there if unknown)                         |
| `SUPABASE_PROJECT_REF`  | variable | `qzovpuspoednlahbxrjp`                                                                                           |
| `SUPABASE_URL`          | secret   | `https://qzovpuspoednlahbxrjp.supabase.co`                                                                       |
| `SUPABASE_KEY`          | secret   | The project's publishable key (Project Settings → API Keys)                                                      |
| `PRODUCTION_URL`        | variable | `https://sds.<account-subdomain>.workers.dev`, no trailing slash (Cloudflare → Workers & Pages → your subdomain) |

The Cloudflare account needs a `workers.dev` subdomain registered (Workers & Pages → Overview) before the first deploy.

### Logs

Cloudflare → Workers & Pages → `sds` → **Logs** shows every request. Server code writes unexpected failures as JSON lines via `logError` (`src/lib/log.ts`), so you can filter on `event`: `role_lookup_failed`, `profile_missing`, `get_user_failed`, `signin_failed`, `signout_failed`. Wrong passwords are not logged, and no line contains an email, password or token.

### Rollback

To put the previous Worker version back:

```bash
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler rollback
```

This rolls back **code only**. Migrations already applied stay in place; fix a bad migration forward with a new one.

## Smoke test

`scripts/smoke.mjs` is a dependency-free Node script that checks over HTTP that sign-up is gone (app routes and Supabase itself), sign-in validates input, caregivers reach `/dashboard` but not `/admin`, the admin reaches `/admin`, and an account without a profile is signed out. Run it against the dev server or the production preview:

```bash
npm run dev            # or: npm run build && npm run preview
BASE_URL=http://localhost:4321 npm run smoke
```

It needs `SUPABASE_URL`, `SUPABASE_KEY` and `SUPABASE_SERVICE_ROLE_KEY` for the same Supabase the server uses (from `.env` or the environment). It creates throwaway users through the Admin API and deletes them at the end. Because only one admin may exist, the admin steps are reported as `SKIP` when an admin is already present (never in CI, which starts from a fresh database).

`SMOKE_MODE=read-only` runs only the anonymous checks (redirects, sign-up lock-down, input validation). It needs just `SUPABASE_URL` and `SUPABASE_KEY` and creates no users, which makes it safe against production:

```bash
SMOKE_MODE=read-only BASE_URL=https://<production-url> SUPABASE_URL=… SUPABASE_KEY=… npm run smoke
```

> **Note:** this script exists primarily to guard the development of the starter itself — it is a fast sanity check that dependency upgrades did not break the build, the Cloudflare adapter or the Supabase auth flow. It is **not** a substitute for a real test suite. Once you build your own product on top of this starter, add proper tests (unit, integration, end-to-end) suited to your application.

## CI

GitHub Actions runs these jobs on every push and PR to `main`:

- **ci** — lint, `astro check` and build. No secrets required.
- **smoke** — starts a local Supabase via the Supabase CLI, runs the database tests (`supabase test db`), builds, serves the production preview on the Cloudflare runtime and runs `npm run smoke` against it. No secrets required; the local service-role key is passed to the smoke step only.
- **preflight** — manual runs from `main` only (Actions → CI → Run workflow): a read-only check of the `production` environment. It runs `wrangler whoami` (Cloudflare token and account), `supabase link` and `supabase migration list` (Supabase token and DB password), and shows which migrations the next deploy will apply. It changes nothing, and `deployment: false` keeps it out of the deployment history.
- **deploy** — pushes to `main` only, after `ci` and `smoke` pass: deploys to production (see [Deployment](#deployment)). Skipped on pull requests.

The `production` environment's deployment-branch policy allows only `main`, so pull-request runs never receive production secrets.

## License

MIT
