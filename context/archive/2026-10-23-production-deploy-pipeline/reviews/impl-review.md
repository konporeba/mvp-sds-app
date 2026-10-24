<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Production Deploy Pipeline

- **Plan**: context/changes/production-deploy-pipeline/plan.md
- **Scope**: All phases (3 of 3)
- **Date**: 2026-10-24
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | WARNING |

## Evidence

- Diff `a24a58d..caa06a8`: every file the plan names changed (`wrangler.jsonc`, `astro.config.mjs`, `src/lib/log.ts`, `src/middleware.ts`, `src/pages/api/auth/signin.ts`, `src/pages/api/auth/signout.ts`, `scripts/smoke.mjs`, `.env.example`, `README.md`, `AGENTS.md`, `.github/workflows/ci.yml`). Nothing outside the plan changed apart from the change folder.
- Re-run locally on Node 24.22.1: `npm run lint` passed, `npx astro check` reported 0 errors, `npm run build` passed, `npx wrangler deploy --dry-run` passed (its only binding is `ASSETS`), and `npx prettier --check` passed. The criterion 1.3 command fails as written (see F4).
- Not re-run locally because Docker isn't running: full smoke, read-only smoke and `supabase test db`. CI run `40076619361` on `main` covers them: `smoke` succeeded (pgTAP `Tests=13 Result: PASS`, "All smoke steps passed") and `deploy` succeeded (`Deployed sds`, the read-only smoke passed against `https://sds.konporeba.workers.dev`).
- `curl` on the production URL returns `302 → /auth/signin`.
- The manual rows (1.8, 1.9, 2.4–2.7, 3.3–3.7) are external or human checks, so the diff has no artifacts for them. Commit `fe69192` records them, and `gh` confirms 2.4: all eight secrets and variables are present.

## Findings

### F1 — Production secrets are reachable from any branch

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ci.yml:65 (`preflight`); GitHub environment `production`
- **Detail**: The `production` environment has no protection rules and no deployment-branch policy (`gh api …/environments/production` → `protection_rules: []`, `deployment_branch_policy: null`). The unplanned `preflight` job runs on every same-repo PR with `environment: production`, so production can't be limited to `main` without breaking it. Any branch whose workflow names `production` therefore gets `SUPABASE_DB_PASSWORD`, `SUPABASE_ACCESS_TOKEN` and `CLOUDFLARE_API_TOKEN`. Preflight also runs `npx wrangler` from the PR's lockfile with the Cloudflare token in its environment. The risk is low today, with one collaborator and Dependabot PRs not receiving environment secrets. It grows with every collaborator or automation added.
- **Fix A ⭐ Recommended**: Restrict `production` to the `main` branch (Settings → Environments → Deployment branches), and change `preflight` to run on `workflow_dispatch` from `main` only
  - Strength: Only code that has passed review and CI on `main` can touch production credentials, which is what the plan's "secrets visible only to this job" intent asked for.
  - Tradeoff: Pending migrations are no longer listed on the PR itself. The deploy log still shows them, and preflight can be run by hand.
  - Confidence: MED — standard GitHub hardening. The preflight trigger change hasn't been tested.
  - Blind spot: Haven't checked whether a branch policy affects the `deployment: false` preflight runs already in history.
- **Fix B**: Keep preflight on PRs and record the accepted risk in the plan and README
  - Strength: Keeps early warning on PRs about broken tokens and pending migrations.
  - Tradeoff: Production credentials stay available to every branch, and the risk is easy to forget when a collaborator joins.
  - Confidence: HIGH — it changes nothing.
  - Blind spot: Future collaborators and automations.
- **Decision**: FIXED (Fix A) — `production` environment restricted to `main` (custom deployment-branch policy); `preflight` now runs on `workflow_dispatch` from `main`; README CI section and AGENTS.md updated.

### F2 — `supabase db push` is not pinned to the linked project, and the CLI version floats

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ci.yml:138 (`setup-cli` `version: latest`), :147 (`supabase db push`)
- **Detail**: The last deploy log warns: "supabase db push will target the local database by default in the next major version. Pass --linked to keep targeting the linked project." The deploy job installs `version: latest`, so the next major CLI release changes what the production migration step does without any commit to this repo. At best the step goes red. At worst it pushes nowhere and the deploy continues, so the new code runs against the old schema, which breaks the plan's migration-before-code ordering.
- **Fix**: Change the deploy step to `supabase db push --linked` and pin `supabase/setup-cli` `version:` to the CLI version the last green run used, in `deploy` (and `preflight`). Do the same for `migration list --linked`, which preflight already passes.
- **Decision**: FIXED — `supabase db push --linked` in `deploy`; `supabase/setup-cli` pinned to `2.122.0` (the release the last green deploy installed) in `smoke`, `preflight` and `deploy`.

### F3 — The preflight job and the configuration check aren't in the plan

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: .github/workflows/ci.yml:65-97 (`preflight`), :111-127 ("Check production configuration")
- **Detail**: Phase 2's contract says "The `ci` and `smoke` jobs are unchanged. On pull requests the `deploy` job shows as skipped" and lists six deploy steps. The implementation adds a seventh job (`preflight`, commit `8379707`) and a fail-fast secrets check as the deploy's first step. Both are useful and documented in README and AGENTS.md, but the plan, which future reviews treat as ground truth, doesn't mention them. F1 follows directly from the preflight addition.
- **Fix**: Add a short "Addendum (implementation)" under Phase 2 in the plan, describing `preflight` and the configuration check, before archiving.
- **Decision**: FIXED — "Addendum (implementation)" added under Phase 2 in plan.md (preflight, configuration check, F1/F2 follow-ups).

### F4 — The Worker config check in criterion 1.3 fails as written

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/production-deploy-pipeline/plan.md:136
- **Detail**: `dist/server/wrangler.json` now contains `kv_namespaces: []` (wrangler writes every binding key, even empty ones). The plan's `if (… || j.kv_namespaces || j.images) process.exit(1)` treats `[]` as truthy and exits 1, although the intent holds: `name` is `sds`, there are no KV namespaces and no `images`, and the dry-run lists only `ASSETS`. Row 1.3 is marked done, so the command either passed with an older wrangler or wasn't run as written. The plan doesn't fail, but anyone reusing the command later will see a false failure.
- **Fix**: Change the check to `j.kv_namespaces?.length || j.images` in the plan (and anywhere it's copied).
- **Decision**: FIXED — plan.md criterion 1.3 now uses `j.kv_namespaces?.length`; the corrected command exits 0 against the current build.

### F5 — Expired sessions will log as `get_user_failed` errors

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/middleware.ts:34
- **Detail**: As planned, everything except `AuthSessionMissingError` is logged. auth-js 2.116 (`GoTrueClient._getUser`) returns other `AuthApiError`s, such as `refresh_token_not_found` or `session_not_found`, for ordinary signed-out states: a tablet left overnight, or a session revoked after a password reset (S-09). Those will show up as `level: "error"` lines and make real failures harder to spot. Not a defect today, because there's almost no traffic.
- **Fix**: When S-09 (password reset) lands, also treat `isAuthApiError(e) && e.status < 500` as an expected sign-out and don't log it. Record that in S-09's plan instead of changing code now.
- **Decision**: FIXED (deferred to S-09) — noted in the S-09 Risk line of `context/foundation/roadmap.md`; no code change now.
