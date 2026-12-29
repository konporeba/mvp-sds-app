# Production Deploy Pipeline Implementation Plan

## Overview

Make every merge to `main` reach production automatically and safely. CI must pass first, then the production database gets its migrations, the Cloudflare Worker is deployed together with its Supabase secrets, and a read-only check confirms the live site is up and locked down. Server-side errors are logged as structured lines that show up in Cloudflare Workers Logs. The change ends with the production rollout: the first deploy, the F-01 migration on the hosted database, the manager's admin account, and local development moved off the production database.

This is roadmap item F-02. It unlocks device testing for S-05 (5-second live moves) and S-06 (offline-safe marks) on the facility's own tablets.

## Current State Analysis

- **Deploy:** none. `.github/workflows/ci.yml` has two jobs, `ci` (lint, `astro check`, build) and `smoke` (local Supabase, `supabase test db`, production preview, smoke test), and nothing that deploys. The repo has no GitHub secrets, variables or environments, so the `ci` job builds with empty `SUPABASE_URL`/`SUPABASE_KEY`, which is fine because they are optional.
- **Worker config** (`wrangler.jsonc`): still named `10x-astro-starter`. `observability.enabled: true` is already on, which means Workers Logs. The build (`dist/server/wrangler.json`) adds a `SESSION` KV binding (the adapter's default Astro sessions driver) and an `IMAGES` binding (the adapter's default `cloudflare-binding` image service). The app uses neither.
- **Runtime secrets:** `astro.config.mjs` declares `SUPABASE_URL`/`SUPABASE_KEY` as `astro:env` server secrets, read at runtime from the Worker's environment, so production needs them as Worker secrets.
- **Production database:** hosted Supabase project `qzovpuspoednlahbxrjp` (chosen as production). Public sign-ups were turned off in its dashboard on 2026-10-23 (verified: `signup_disabled`). The F-01 migration has **not** been applied there. The Supabase CLI on the developer's machine is logged into a different account that cannot see this project.
- **Accounts:** Wrangler is not logged in on the developer's machine (expired token). A Cloudflare account is assumed to exist.
- **Local dev points at production:** the developer's `.env` holds the hosted project's URL and publishable key and there is no `.dev.vars`, so `npm run dev`, `npm run build`/`preview` and the scripts all talk to production by default. During F-01 this caused three accidental sign-in attempts against the hosted project.
- **Error visibility gaps:** `src/middleware.ts` silently turns a failed role lookup into a redirect (by design: fail closed), and `src/pages/api/auth/signin.ts` passes every Supabase error into a redirect. Neither leaves a trace for the developer.

## Desired End State

- A push to `main` runs `ci` and `smoke`. Only if both pass, a `deploy` job (GitHub environment `production`) runs, in this order:
  1. `supabase db push` to the production project.
  2. Build.
  3. `wrangler deploy --secrets-file` (Worker `sds`, served at `https://sds.<account-subdomain>.workers.dev`).
  4. A read-only post-deploy check against the live URL.
- A failure at any step turns the run red, and GitHub notifies the developer. Deploys never overlap.
- The deployed Worker has no unused bindings: no KV, no Images.
- Unexpected server-side failures (role lookup errors, Supabase errors other than bad credentials, uncaught exceptions) appear in Workers Logs as JSON lines with an `event` name and no email addresses or passwords.
- Production has the F-01 schema, a Site URL pointing at the production URL, and the manager's admin account.
- Local development uses the local Supabase stack by default. Production values live only in GitHub secrets, Cloudflare and a gitignored `.env.production` used for one-off scripts.

**Verify by:** a green deploy run on `main` whose post-deploy check passes, signing in as the manager on the production URL (desktop and a facility tablet), and a deliberately triggered error showing up in Workers Logs.

### Key Discoveries:

- `npx wrangler deploy --help` (wrangler 4.152): `--secrets-file` uploads secrets with the version, so the code and its secrets go live together. Secrets are additive and never deleted by deploys.
- `node_modules/@astrojs/cloudflare/dist/index.js:108`: the adapter enables KV sessions only when `session !== false` and no driver is set. `session: false` in `astro.config.mjs` removes the `SESSION` binding.
- `node_modules/@astrojs/cloudflare/dist/utils/image-config.js:4`: the image service defaults to `cloudflare-binding`. `imageService: "passthrough"` drops the `IMAGES` binding (the app has no images).
- `.wrangler/deploy/config.json` is written by the build and redirects `wrangler deploy` (run from the repo root) to `dist/server/wrangler.json`, so the deploy job must build in the same job.
- `scripts/smoke.mjs` already separates anonymous steps (home/dashboard/admin redirects, sign-up 404s, direct Supabase sign-up rejected) from steps that need the service-role key. A read-only mode is a small branch, not a new script.
- `.gitignore` already ignores `.env.production`, which makes it a natural home for production values used by `create-admin`.

## What We're NOT Doing

- PR preview deploys (they would share the production database; unsafe without a second Supabase project).
- A custom domain (production uses the `workers.dev` subdomain for now).
- Sentry or any error-tracking service, alerting, or dashboards. Workers Logs plus GitHub's failed-run emails only.
- Automatic rollback. A failed check turns the run red; rollback is manual (`npx wrangler rollback`), documented in the README.
- Running the full (user-creating) smoke test against production.
- A staging environment or second Supabase project.
- Supabase backups, plan upgrades or pause-prevention (see Open Risks in the brief).
- Email sending (S-02).

## Implementation Approach

1. **Make the app deploy-ready and observable locally first.** Rename the Worker, drop the unused bindings, add structured error logging, add the read-only smoke mode, and move local dev off production. Everything is verifiable without any cloud account.
2. **Add the gated deploy job and the docs.** The job does nothing on PRs, so the branch can be reviewed and merged safely once the secrets exist.
3. **Roll out.** Run the pre-merge checks against the hosted project, merge, watch the first deploy (including the first production migration), then do the human steps only the developer can do: Site URL, the manager's account, the tablet look.

## Critical Implementation Details

**Migration-before-code ordering.** The deploy job pushes migrations _before_ deploying code. If the deploy (or the check) then fails, the previous code version keeps running against the new schema. Migrations must therefore be backward-compatible with the currently deployed code: expand first (add columns/tables), contract (drop/rename) only in a later deploy. This rule goes into AGENTS.md.

**First production push backfills existing users.** The F-01 migration gives every existing `auth.users` row a `caregiver` profile. The hosted project allowed public sign-up until 2026-10-23, so any account in it (test sign-ups, strangers) would become a caregiver with access. Phase 3 reviews and deletes unknown users **before** the merge that triggers the first push.

**Secrets file hygiene.** The deploy job writes `SUPABASE_URL`/`SUPABASE_KEY` to a JSON file under `$RUNNER_TEMP` (never the workspace) for `--secrets-file` and deletes it in an `always()` step. The build must not receive production secrets: it would bake them into `dist/server/.dev.vars`, which is harmless for deploy but pointless.

## Phase 1: Deploy-ready App

### Overview

Rename the Worker and remove unused bindings, add structured error logging at the server boundaries, give the smoke test a read-only mode, and switch local development to the local Supabase stack.

### Changes Required:

#### 1. Worker config and adapter options

**Files**: `wrangler.jsonc`, `astro.config.mjs`

**Intent**: Deploy a Worker named for the product, with only the bindings it uses, so the first deploy needs no extra Cloudflare resources or token permissions.

**Contract**:

- `wrangler.jsonc`: `"name": "sds"`. Keep `observability.enabled: true` and the existing `compatibility_date`/flags.
- `astro.config.mjs`: top-level `session: false`; `cloudflare({ imageService: "passthrough" })`.
- After `npm run build`, `dist/server/wrangler.json` has `name: "sds"` and no `kv_namespaces` or `images` keys.

#### 2. Structured error logging

**Files**: `src/lib/log.ts` (new), `src/middleware.ts`, `src/pages/api/auth/signin.ts`, `src/pages/api/auth/signout.ts`

**Intent**: Make unexpected server-side failures visible in Workers Logs without changing any user-facing behaviour.

**Contract**:

- `src/lib/log.ts` exports `logError(event: string, details?: Record<string, unknown>)`, which writes one `console.error(JSON.stringify({ level: "error", event, ...details }))` line. Workers Logs indexes JSON fields. Callers pass error `code`/`status`/`message` and the user id where relevant, **never** an email address, password or token.
- `src/middleware.ts`: log `role_lookup_failed` (user id, error code/message) in the existing query-error branch, and `profile_missing` (user id) in the fail-closed branch. Log `get_user_failed` when `getUser()` returns an error that is not the normal "no session" case (`AuthSessionMissingError`).
- `signin.ts`: log `signin_failed` only for Supabase errors that are not credential problems (status ≥ 500, or a non-API/network error). Invalid credentials and zod rejections are not logged.
- `signout.ts`: log `signout_failed` if `signOut()` returns an error (the redirect still happens).
- Uncaught exceptions are already captured by Workers Logs; no global handler is added.

#### 3. Read-only smoke mode

**File**: `scripts/smoke.mjs`

**Intent**: Let CI verify production after each deploy using only public values, without creating accounts in the production database.

**Contract**: `SMOKE_MODE=read-only` runs only the anonymous steps:

- `/`, `/dashboard` and `/admin` redirect to sign-in;
- `/auth/signup` and `POST /api/auth/signup` return 404;
- a direct Supabase sign-up is rejected;
- sign-in with invalid input is rejected.

In this mode only `SUPABASE_URL` and `SUPABASE_KEY` are required. `SUPABASE_SERVICE_ROLE_KEY` is neither required nor read, and no users are created. The default mode is unchanged. The header comment documents both modes.

#### 4. Local development off production

**Files**: developer's local `.env`, `.dev.vars`, `.env.production` (all gitignored); `.env.example`; `README.md`

**Intent**: Remove the "which Supabase am I hitting" trap. Local commands use the local stack; production values are used only on purpose.

**Contract**:

- The current `.env` contents (hosted URL + publishable key) move to `.env.production`. `.env` and `.dev.vars` get the local stack's `SUPABASE_URL`/`SUPABASE_KEY` (from `npx supabase status -o env`), and `.env` also gets the local `SUPABASE_SERVICE_ROLE_KEY` for the scripts.
- The implementer shows the developer the planned edits and gets a yes before touching these files. They are the developer's, and outside git.
- README "Getting Started" and "Supabase Configuration" say local dev uses the local stack, and that production values live in `.env.production` and are used explicitly: `node --env-file=.env.production scripts/create-admin.mjs <email>`.
- `.env.example` notes the same split in a comment.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`
- Build succeeds and the Worker config is clean: `npm run build`, then `node -e "const j=require('./dist/server/wrangler.json'); if (j.name!=='sds'||j.kv_namespaces?.length||j.images) process.exit(1)"`
- Wrangler accepts the bundle without uploading: `npx wrangler deploy --dry-run`
- Full smoke passes against the local production preview: `npm run build && npm run preview -- --port 4321`, then `npm run smoke`
- Read-only smoke passes against the same preview with no service-role key in the environment: `SMOKE_MODE=read-only npm run smoke`
- Database tests still pass: `npx supabase test db`

#### Manual Verification:

- With `.env`/`.dev.vars` on the local stack, `npm run dev` signs in a local-only user (proves dev no longer reaches production)
- A forced role-lookup failure locally (temporarily `revoke select on public.profiles from authenticated` in local Studio, then reload `/dashboard`) prints one `role_lookup_failed` JSON line in the dev server output with a user id and no email; the grant is restored afterwards

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Gated Deploy Job and Docs

### Overview

Add the `deploy` job to CI, document deploy, rollback and logs, and have the developer create the Cloudflare and Supabase tokens and the GitHub `production` environment.

### Changes Required:

#### 1. Deploy job

**File**: `.github/workflows/ci.yml`

**Intent**: Turn a green push to `main` into a production deploy, in a safe order, with secrets visible only to this job.

**Contract**:

- New job `deploy` with `needs: [ci, smoke]` and `if: github.event_name == 'push' && github.ref == 'refs/heads/main'`. It uses `environment: { name: production, url: ${{ vars.PRODUCTION_URL }} }` and `concurrency: { group: production-deploy, cancel-in-progress: false }`.
- Steps, in order:
  1. checkout; setup-node (`node-version-file: .nvmrc`, npm cache); `npm ci`; `supabase/setup-cli@v1`.
  2. **Migrations**: `supabase link --project-ref "$SUPABASE_PROJECT_REF"`, then `supabase db push`. Env: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` (secrets) and `SUPABASE_PROJECT_REF` (var).
  3. **Build**: `npm run build`, without Supabase secrets in its environment.
  4. **Deploy**: write `{"SUPABASE_URL": …, "SUPABASE_KEY": …}` to `$RUNNER_TEMP/worker-secrets.json`, then `npx wrangler deploy --secrets-file "$RUNNER_TEMP/worker-secrets.json"`. Env: `CLOUDFLARE_API_TOKEN` (secret) and `CLOUDFLARE_ACCOUNT_ID` (var).
  5. **Cleanup** (`if: always()`): delete the secrets file.
  6. **Post-deploy check**: `BASE_URL=${{ vars.PRODUCTION_URL }} SMOKE_MODE=read-only SUPABASE_URL=… SUPABASE_KEY=… npm run smoke`.
- The `ci` and `smoke` jobs are unchanged. On pull requests the `deploy` job shows as skipped.

#### 2. Documentation

**Files**: `README.md`, `AGENTS.md`

**Intent**: Replace the starter's manual `wrangler deploy` instructions with the real pipeline, and record the two rules that keep it safe.

**Contract**:

- **README "Deployment"** is rewritten:
  - how a merge to `main` deploys (job order);
  - the GitHub `production` environment's secrets and variables (table below);
  - how to read logs (Cloudflare dashboard → Workers → `sds` → Logs, filtering on `event`);
  - manual rollback (`npx wrangler rollback` with `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`, plus the warning that migrations are not rolled back).
- **README "Hosted Supabase setup"** (from F-01): steps 2–3 point at the deploy job (migrations) and at `.env.production` (`create-admin`).
- **AGENTS.md**:
  - Environment & CI: CI deploys `main` to production after `ci` + `smoke`.
  - **Migrations** hard rule: migrations must stay compatible with the currently deployed code (expand first, contract in a later deploy), because they are pushed before the code.
  - Server code logs unexpected failures with `logError` from `@/lib/log` and never logs emails, passwords or tokens.

| Name                    | Kind     | Value / where to get it                                                                                               |
| ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | secret   | Cloudflare dashboard → My Profile → API Tokens → template "Edit Cloudflare Workers"                                   |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Cloudflare dashboard → Workers & Pages → Account ID                                                                   |
| `SUPABASE_ACCESS_TOKEN` | secret   | Personal access token of the Supabase account that owns `qzovpuspoednlahbxrjp`                                        |
| `SUPABASE_DB_PASSWORD`  | secret   | Database password of `qzovpuspoednlahbxrjp` (Settings → Database; reset if unknown)                                   |
| `SUPABASE_PROJECT_REF`  | variable | `qzovpuspoednlahbxrjp`                                                                                                |
| `SUPABASE_URL`          | secret   | `https://qzovpuspoednlahbxrjp.supabase.co`                                                                            |
| `SUPABASE_KEY`          | secret   | The project's publishable (anon) key                                                                                  |
| `PRODUCTION_URL`        | variable | `https://sds.<account-subdomain>.workers.dev` (Cloudflare dashboard → Workers & Pages → your `workers.dev` subdomain) |

#### Addendum (implementation)

Added during implementation and adjusted after the implementation review (`reviews/impl-review.md`):

- **`preflight` job** (commit `8379707`): a read-only production check (`wrangler whoami`, `supabase link` + `supabase migration list --linked`) with `environment: { name: production, deployment: false }`. It first ran on same-repo PRs; after review F1 it runs only on `workflow_dispatch` from `main`, and the `production` environment's deployment-branch policy allows only `main`.
- **"Check production configuration"** as the first `deploy` step: fails fast and names any missing secret or variable.
- **CLI hardening** after review F2: `supabase db push --linked`, and `supabase/setup-cli` pinned to `2.122.0` in `smoke`, `preflight` and `deploy`.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Workflow and docs are formatted: `npx prettier --check .github/workflows/ci.yml README.md AGENTS.md`
- CI is green on the PR, with `deploy` skipped: `gh pr checks <pr>`

#### Manual Verification:

- GitHub environment `production` exists with all eight secrets/variables from the table (`gh secret list --env production`, `gh variable list --env production`)
- The Cloudflare token works: `CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler whoami` shows the account
- The Supabase token sees the production project: `SUPABASE_ACCESS_TOKEN=… npx supabase projects list` includes `qzovpuspoednlahbxrjp`
- README "Deployment" reads correctly for someone deploying for the first time

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Production Rollout

### Overview

Run the pre-merge checks against the hosted project, merge so the first deploy runs (including the first production migration), then finish the human-only steps.

### Changes Required:

#### 1. Pre-merge checks on the hosted project

**Files**: none (hosted project, read and cleaned through the dashboard/CLI)

**Intent**: Make sure the first migration push cannot turn a stray account into a caregiver, and that the project's migration history matches the repo.

**Contract**:

- Authentication → Users on `qzovpuspoednlahbxrjp` is reviewed; every account that is not a known staff member is deleted.
- `SUPABASE_ACCESS_TOKEN=… npx supabase link --project-ref qzovpuspoednlahbxrjp`, then `npx supabase migration list --linked`. The only migration shown is `20261023200000` as pending; nothing exists remotely that the repo doesn't have.

#### 2. First deploy

**Files**: none new (merge of the Phase 1–2 PR)

**Intent**: Prove the pipeline end to end on the real accounts.

**Contract**: Merging the PR runs `deploy` on `main`. The migration is applied, the Worker `sds` is deployed with its secrets, and the read-only check passes against `PRODUCTION_URL`.

#### 3. Hosted configuration and admin account

**Files**: hosted Supabase settings; developer's `.env.production`

**Intent**: Make production usable by the manager.

**Contract**:

- Supabase → Authentication → URL Configuration → Site URL = `PRODUCTION_URL`.
- `.env.production` temporarily gets `SUPABASE_SERVICE_ROLE_KEY` (the production secret key). Then `node --env-file=.env.production scripts/create-admin.mjs <the manager's email>` runs, and the key is removed again.
- The printed password is handed to the manager in person.

### Success Criteria:

#### Automated Verification:

- The deploy run on `main` is green: `gh run list --branch main --limit 1` shows success, and its log has `Applying migration 20261023200000…`, the deployed `workers.dev` URL, and "All smoke steps passed"
- The production URL serves the app: `curl -s -o /dev/null -w "%{http_code} %{redirect_url}" "$PRODUCTION_URL/"` → `302 …/auth/signin`

#### Manual Verification:

- Unknown accounts were removed from the hosted project before merging, and `supabase migration list --linked` showed only `20261023200000` pending
- Site URL is set to `PRODUCTION_URL`
- The manager's admin account exists; signing in on the production URL reaches `/admin`
- Workers Logs for `sds` shows the deploy's requests, and a deliberately wrong-password sign-in leaves no error line (credential errors are not logged)
- The production URL opens and signs in on one of the facility's tablets (iOS or Android), with no horizontal scrolling

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Unit Tests:

- None. There's no unit runner; `logError` is a one-line wrapper.

### Integration Tests:

- **Existing CI:** `supabase test db` and the full smoke test keep guarding every PR and push.
- **New post-deploy check:** read-only smoke against production on every deploy (redirects, sign-up 404s, Supabase sign-up rejected, zod rejection).

### Manual Testing Steps:

1. Locally: `npm run dev` on the local stack and sign in. Force a role-lookup failure and watch for the `role_lookup_failed` line.
2. Open a PR. CI is green and `deploy` shows as skipped.
3. Clean the hosted users, check `migration list`, then merge. Watch the deploy run until the check passes.
4. Set the Site URL, create the manager's account, and sign in on desktop and on a facility tablet.
5. Open Workers Logs and find the requests from step 4.

## Performance Considerations

- The deploy adds roughly 2–3 minutes after `ci` + `smoke`, and production updates about 6–7 minutes after a merge. That's acceptable for a solo developer.
- Logging only fires on failure paths, so there's no per-request cost.

## Migration Notes

- The first `supabase db push` to production applies `20261023200000_create_profiles_and_roles.sql`, including its backfill. That's why Phase 3 removes unknown users first.
- **Rollback:** code rolls back with `npx wrangler rollback`. Schema has no automatic rollback; a bad migration is fixed forward with a new migration (hence the expand/contract rule).

## References

- Roadmap item: `context/foundation/roadmap.md` (F-02)
- F-01 hosted checklist: `README.md` → "Hosted Supabase setup"; archive `context/archive/2026-10-23-admin-only-access/`
- Lessons: `context/foundation/lessons.md`
- Current CI: `.github/workflows/ci.yml`
- Worker config: `wrangler.jsonc`, `astro.config.mjs`
- Adapter session default: `node_modules/@astrojs/cloudflare/dist/index.js:108`
- Smoke test: `scripts/smoke.mjs`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Deploy-ready App

#### Automated

- [x] 1.1 Linting passes — d0d642f
- [x] 1.2 Type checking passes — d0d642f
- [x] 1.3 Build succeeds and the Worker config is clean — d0d642f
- [x] 1.4 Wrangler accepts the bundle without uploading — d0d642f
- [x] 1.5 Full smoke passes against the local production preview — d0d642f
- [x] 1.6 Read-only smoke passes without a service-role key — d0d642f
- [x] 1.7 Database tests still pass — d0d642f

#### Manual

- [x] 1.8 Local dev signs in a local-only user — d0d642f
- [x] 1.9 Forced role-lookup failure logs one role_lookup_failed line without email — d0d642f

### Phase 2: Gated Deploy Job and Docs

#### Automated

- [x] 2.1 Linting passes — 8379707
- [x] 2.2 Workflow and docs are formatted — 8379707
- [x] 2.3 CI is green on the PR with deploy skipped — 8379707

#### Manual

- [x] 2.4 GitHub production environment has all secrets and variables — 8379707
- [x] 2.5 Cloudflare token works with wrangler whoami — 8379707
- [x] 2.6 Supabase token sees the production project — 8379707
- [x] 2.7 README Deployment section reads correctly — 8379707

### Phase 3: Production Rollout

#### Automated

- [x] 3.1 Deploy run on main is green with migration, URL and passing check — fe69192
- [x] 3.2 Production URL serves the app — fe69192

#### Manual

- [x] 3.3 Unknown hosted accounts removed and migration list checked before merge — fe69192
- [x] 3.4 Site URL set to the production URL — fe69192
- [x] 3.5 The manager's admin account reaches /admin on production — fe69192
- [x] 3.6 Workers Logs shows requests and no line for a wrong password — fe69192
- [x] 3.7 Production URL works on a facility tablet — fe69192
