# Putting it live

[← Back to the README](../README.md)

**On this page:** [First time](#hosted-supabase-setup) · [Deployment](#deployment) · [Production environment](#production-environment) · [Production values](#production-values) · [Email](#email-resend) · [CI](#ci) · [Logs](#logs) · [Rollback](#rollback) · [Checks on devices](#checks-on-devices)

`<project-ref>` stands for the reference of your hosted Supabase project.

## Hosted Supabase setup

Do these in order when provisioning a hosted project, so nobody can sign up in between:

1. Dashboard → **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up" (keep the Email provider enabled).
2. Apply the migrations: the deploy job does this on every merge to `main` (see [Deployment](#deployment)). Before the very first push, delete any account in Authentication → Users that isn't a known staff member: the roles migration gives every existing user a caregiver profile.
3. Create the admin: add `SUPABASE_SERVICE_ROLE_KEY=<secret key>` (Dashboard → Settings → API Keys) to `.env.production`, run `node --env-file=.env.production scripts/create-admin.mjs <admin's email>`, then remove the key from `.env.production` again. Don't pass the key inline on the command line, where it stays in shell history.
4. Hand the printed password to the admin.

## Deployment

Production runs on [Cloudflare Workers](https://workers.cloudflare.com/) as the Worker `sds` (`https://sds.<account-subdomain>.workers.dev`), backed by the hosted Supabase project `<project-ref>`. Nobody deploys by hand: every push to `main` runs the `deploy` job in `.github/workflows/ci.yml` once `ci` and `smoke` pass. Deploys run one at a time, in this order:

1. **Check configuration**: fails fast and names any missing secret or variable.
2. **Migrations**: `supabase link` + `supabase db push` to the production database.
3. **Build**: `npm run build` (no secrets needed).
4. **Deploy**: `wrangler deploy --secrets-file`, so the code and its secrets (`SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`) go live together.
5. **Check**: `SMOKE_MODE=read-only npm run smoke` against the production URL (anonymous requests only; no data is created).

Any failed step turns the run red and GitHub emails you. Pull requests never deploy.

Migrations go live **before** the code, so a migration must keep working with the code that is already running: add columns and tables first, and remove or rename them only in a later deploy.

## Production environment

The `deploy` job reads these from the GitHub environment **`production`** (repo → Settings → Environments):

| Name                        | Kind     | Where to get it                                                                                                  |
| --------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`      | secret   | Cloudflare → My Profile → API Tokens → Create Token → template "Edit Cloudflare Workers"                         |
| `CLOUDFLARE_ACCOUNT_ID`     | variable | Cloudflare → Workers & Pages → Account ID (right-hand panel)                                                     |
| `SUPABASE_ACCESS_TOKEN`     | secret   | Supabase → Account → Access Tokens, logged in as the account that owns `<project-ref>`                           |
| `SUPABASE_DB_PASSWORD`      | secret   | The project's database password (Project Settings → Database; reset it there if unknown)                         |
| `SUPABASE_PROJECT_REF`      | variable | `<project-ref>`                                                                                                  |
| `SUPABASE_URL`              | secret   | `https://<project-ref>.supabase.co`                                                                              |
| `SUPABASE_KEY`              | secret   | The project's publishable key (Project Settings → API Keys)                                                      |
| `SUPABASE_SERVICE_ROLE_KEY` | secret   | The project's secret key (Project Settings → API Keys → Secret keys); bypasses RLS, used only to create accounts |
| `RESEND_API_KEY`            | secret   | Resend → API Keys, with sending access only (see [Email (Resend)](#email-resend))                                |
| `EMAIL_FROM`                | secret   | The sender, on the verified Resend domain, e.g. `SDS <no-reply@mail.example.org>`                                |
| `PRODUCTION_URL`            | variable | `https://sds.<account-subdomain>.workers.dev`, no trailing slash (Cloudflare → Workers & Pages → your subdomain) |

The Cloudflare account needs a `workers.dev` subdomain registered (Workers & Pages → Overview) before the first deploy.

Set secrets from your own terminal so their values never land in a file or shell history: `gh secret set <NAME> --env production` prompts for the value.

## Production values

Production is the hosted Supabase project `<project-ref>`. Its values never go into `.env` or `.dev.vars`. Keep them in `.env.production` (gitignored) and pass that file explicitly to the rare one-off script that needs production:

```
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_KEY=<publishable key: Dashboard → Settings → API Keys>
```

```bash
node --env-file=.env.production scripts/create-admin.mjs <email>
```

The deployed app gets its values from the deploy pipeline, not from these files.

## Email (Resend)

New caregivers get their password by email. Production sends it through [Resend](https://resend.com); locally and in CI it goes to the Supabase stack's Mailpit instead (`EMAIL_TRANSPORT=mailpit`), and production never sets `EMAIL_TRANSPORT` or `MAILPIT_URL`.

1. Create a Resend account and add a sending domain you control (Domains → Add Domain), e.g. `mail.example.org`.
2. Add the DNS records Resend lists (SPF and DKIM) at your DNS provider and wait until the domain shows **Verified**. A DMARC record (`_dmarc` TXT `v=DMARC1; p=none;`) also helps keep the mail out of spam.
3. API Keys → Create API Key with **Sending access**, limited to that domain. Store it as the `RESEND_API_KEY` secret.
4. Store the sender, an address on that domain, as `EMAIL_FROM`, e.g. `SDS <no-reply@mail.example.org>`.

Until all of `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` and `EMAIL_FROM` are set, the deploy job stops at its configuration check. If an email cannot be sent, the account is not created (the auth user is rolled back) and the admin sees an error, so a caregiver is never left without their password. Sending gives up after 10 seconds. If an account is still left behind without its email (after `account_rollback_failed`, or if the admin closed the page mid-request), creating it again says the address already exists: delete that user in Supabase → Authentication → Users, then create the account again.

## CI

GitHub Actions runs these jobs on every push and PR to `main`:

- **ci** — lint, `astro check` and build. No secrets required.
- **smoke** — starts a local Supabase via the Supabase CLI (with Mailpit), runs the database tests (`supabase test db`), builds, serves the production preview on the Cloudflare runtime and runs `npm run smoke` against it. No secrets required: the preview gets the throwaway stack's own service-role key and sends email to its Mailpit.
- **preflight** — manual runs from `main` only (Actions → CI → Run workflow): a read-only check of the `production` environment. It runs `wrangler whoami` (Cloudflare token and account), `supabase link` and `supabase migration list` (Supabase token and DB password), and shows which migrations the next deploy will apply. It changes nothing, and `deployment: false` keeps it out of the deployment history.
- **deploy** — pushes to `main` only, after `ci` and `smoke` pass: deploys to production (see [Deployment](#deployment)). Skipped on pull requests.

The `production` environment's deployment-branch policy allows only `main`, so pull-request runs never receive production secrets.

## Logs

Cloudflare → Workers & Pages → `sds` → **Logs** shows every request. Server code writes unexpected failures as JSON lines via `logError` (`src/lib/log.ts`), so you can filter on `event`: `role_lookup_failed`, `profile_missing`, `get_user_failed`, `signin_failed`, `signout_failed`, `workshop_lookup_failed`; account creation and password reset log `account_admin_check_failed`, `account_create_failed`, `account_not_configured`, `account_email_failed`, `account_rollback_failed` (an auth user may be left behind: delete it in Supabase → Authentication → Users), a reset also `password_reset_failed`, `password_reset_sessions_failed`, `password_reset_email_failed`, and email sending `email_send_failed`, `email_not_configured`. Wrong passwords are not logged, and no line contains an email, password or token.

## Rollback

To put the previous Worker version back:

```bash
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler rollback
```

This rolls back **code only**. Migrations already applied stay in place; fix a bad migration forward with a new one.

## Checks on devices

After a change to offline use, on iOS and Android tablets, in production:

1. Open a workshop and `/participants` online, switch on airplane mode, mark and move a few participants, close the browser, reopen it: the changes are still marked as waiting.
2. Switch airplane mode off: the banner reads "Wszystko zapisane" and a second device shows the changes.
3. Set the tablet clock one hour off, move a participant: ordering against another device stays sensible. Set it a day ahead: the tap is stored with the server's time, not the future.

## Checking the reminders

Check production with `select * from reminder_runs order by id desc limit 5` (Supabase SQL editor) and the Cloudflare dashboard (Workers → sds → Settings → Triggers). The first run after a deploy reminds about every date already inside a window, in one email.
