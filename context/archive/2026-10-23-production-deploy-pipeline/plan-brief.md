# Production Deploy Pipeline — Plan Brief

> Full plan: `context/changes/production-deploy-pipeline/plan.md`

## What & Why

Today nothing deploys: SDS runs only on the developer's machine. This change makes every merge to `main` reach production automatically, but only after CI passes. Migrations go first, then the Cloudflare Worker ships with its Supabase secrets, and a read-only check confirms the live site. Server-side errors become visible in Cloudflare Workers Logs. The point is to get SDS onto the facility's own tablets, the only place the two hardest promises (live moves within 5 seconds, nothing lost offline) can be proven.

## Starting Point

CI runs lint, type check, build, database tests and a full smoke test, but has no deploy job and no secrets. The Worker is still named after the starter and carries two unused bindings. The hosted Supabase project `qzovpuspoednlahbxrjp` exists, with sign-ups already off, but doesn't have F-01's migration yet. The developer's local `.env` points at that production project.

## Desired End State

A merge to `main` updates `https://sds.<account>.workers.dev` within about 7 minutes, or turns the run red and emails the developer. Production has the role schema and the manager's admin account, and opens on a facility tablet. Unexpected server failures show up in Workers Logs as JSON lines with an `event` name and no personal data. Local development uses the local stack, and production values are used only on purpose.

## Key Decisions Made

| Decision            | Choice                                                                 | Why (1 sentence)                                                                                 |
| ------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Production database | Existing project `qzovpuspoednlahbxrjp`                                | It already exists and already has sign-ups off; local dev moves to the local stack instead.      |
| Deploy trigger      | `deploy` job in `ci.yml`, after `ci` + `smoke`, on push to `main` only | Nothing broken reaches the tablets, and secrets are scoped to a GitHub `production` environment. |
| Migrations          | CI runs `supabase db push` before `wrangler deploy`                    | Schema and code ship together in the right order; no forgotten manual step.                      |
| Worker secrets      | `wrangler deploy --secrets-file` from GitHub environment secrets       | Code and its secrets go live in the same step.                                                   |
| Error visibility    | Workers Logs + `logError` JSON lines at server boundaries              | No new service; today's silent fail-closed paths leave a trace.                                  |
| Domain              | `workers.dev` subdomain                                                | Works immediately with no DNS; a custom domain can come later.                                   |
| Post-deploy check   | Read-only smoke mode (anonymous requests only)                         | Proves the deploy is live and locked down without creating accounts in production.               |
| Failed check        | Red run + manual `wrangler rollback`                                   | Auto-rollback would revert code but not schema, which could be worse than the failure.           |
| Extra scope         | The manager's production account; local dev moved off production       | Finishes F-01's hosted checklist and removes the "which Supabase?" trap.                         |

## Scope

**In scope:**

- Worker renamed `sds`; unused `SESSION`/`IMAGES` bindings removed
- `logError` helper and logging in middleware, sign-in and sign-out
- `SMOKE_MODE=read-only` in `scripts/smoke.mjs`
- Gated `deploy` job with migrations, secrets file and post-deploy check
- README/AGENTS.md: deploy, logs, rollback, the expand/contract migration rule
- Rollout: hosted user cleanup, first deploy, Site URL, the manager's account, tablet check

**Out of scope:** PR preview deploys, custom domain, Sentry or alerting, automatic rollback, full smoke against production, staging project, email sending (S-02).

## Architecture / Approach

```
push to main ─► ci ─┐
              smoke ─┴─► deploy (env: production, one at a time)
                           1. supabase link + db push      (access token, DB password)
                           2. npm run build                (no secrets)
                           3. wrangler deploy --secrets-file  (SUPABASE_URL/KEY)
                           4. smoke SMOKE_MODE=read-only against PRODUCTION_URL
```

## Phases at a Glance

| Phase                        | What it delivers                                                        | Key risk                                                               |
| ---------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1. Deploy-ready app          | Clean Worker config, error logging, read-only smoke, local dev off prod | Editing the developer's local env files (confirmed before touching)    |
| 2. Gated deploy job and docs | `deploy` job, GitHub `production` environment, README/AGENTS.md         | Secrets set up wrong; only surfaces on the first real deploy           |
| 3. Production rollout        | First deploy + migration, Site URL, the manager's account, tablet check | Backfill turning stray hosted accounts into caregivers (cleaned first) |

**Prerequisites:**

- A Cloudflare account, plus access to the Supabase account that owns `qzovpuspoednlahbxrjp` (for an access token and the DB password).
- The manager's email address.
- One facility tablet for the final check.

**Estimated effort:** ~2 sessions. Phases 1–2 are code and docs; Phase 3 is mostly guided manual steps.

## Open Risks & Assumptions

- **Migration ordering:** migrations run before code. A failed deploy leaves old code on the new schema, so migrations must be expand/contract (new AGENTS.md rule).
- **Free-plan pausing:** Supabase free projects pause after about a week without activity, for example over holidays. Not handled here; revisit before go-live.
- **Hosted migration history:** this assumes the hosted project has no migrations the repo lacks. Phase 3 checks before merging.
- **CLI version:** CI uses `supabase/setup-cli` at `latest`, so a CLI change could break the deploy job. Pinning is cheap if that happens.

## Success Criteria (Summary)

- A merge to `main` deploys to the `workers.dev` URL with no manual steps, and a broken build or check never replaces the running version silently.
- The manager can sign in to production on a facility tablet and reach `/admin`.
- When something fails on the server, the developer can find it in Workers Logs by its `event` name.
