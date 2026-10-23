<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Admin-only Access and Roles

- **Plan**: context/changes/admin-only-access/plan.md
- **Scope**: All 3 phases (full plan)
- **Date**: 2026-10-23
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 2 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | WARNING |
| Scope Discipline    | PASS    |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | PASS    |
| Success Criteria    | WARNING |

Evidence: lint, `astro check` and build pass; `supabase test db` passes 13/13; no sign-up references remain in `src/`. CI on `3f0e674` is green (database tests 13/13, smoke 25/25 including the admin path). Every file named in the plan is in the diff. The extras are `src/pages/index.ts` (replaces the planned `index.astro`, see F3) and the CI Node pin (user-approved fix).

## Findings

### F1 — Smoke test uses a fixed, public password for its throwaway accounts

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: scripts/smoke.mjs:15
- **Detail**: Every smoke user, including the temporary admin created when no admin exists, gets the committed password `Smoke-Test-Passw0rd!`. The README says smoke may run against a cloud project. If such a run is killed before the `finally` cleanup (Ctrl+C, crash, network drop), accounts with a publicly known password stay behind. One of them could be an admin on a project that has no real admin yet.
- **Fix**: Generate the password per run (`crypto.randomUUID()` plus a fixed suffix to satisfy the password rules), keeping the script dependency-free.
- **Decision**: FIXED — per-run random password via randomUUID() from node:crypto

### F2 — New tables inherit TRUNCATE (and full DML) grants for anon/authenticated by default

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261023200000_create_profiles_and_roles.sql:73 (fixed here); applies to every future migration
- **Detail**: `pg_default_acl` for schema `public` grants `arwdDxtm` (including `D` = TRUNCATE) to `anon` and `authenticated` on every new table. TRUNCATE ignores RLS. `profiles` now does `revoke all` plus `grant select`, but nothing makes S-01 onwards (rooms, participants, schedules, attendance) do the same. This was caught only by manual inspection during Phase 1.
- **Fix A ⭐ Recommended**: Record it as a lesson and extend the AGENTS.md **Migrations** rule. Every new table does `revoke all … from anon, authenticated`, then grants only the operations its policies cover, and its pgTAP test asserts that truncate is rejected.
  - Strength: Explicit per table, visible in each migration, and follows the existing `profiles` migration plus its truncate test.
  - Tradeoff: Relies on every slice following the rule; a forgotten revoke is silent.
  - Confidence: HIGH — the pattern is already proven in this migration and test.
  - Blind spot: None significant.
- **Fix B**: Add a migration that changes the defaults: `alter default privileges for role postgres in schema public revoke truncate on tables from anon, authenticated`.
  - Strength: Fixes it at the source for tables created by `postgres` (the migration role).
  - Tradeoff: Global, invisible behaviour; it doesn't cover objects created by `supabase_admin`, and reviewers reading a later migration won't see why truncate is absent.
  - Confidence: MED — not verified how `supabase db push` on the hosted project assigns object ownership.
  - Blind spot: Interaction with Supabase-managed schemas and future platform changes to default privileges.
- **Decision**: FIXED via Fix A + ACCEPTED-AS-RULE: New tables inherit TRUNCATE and full write grants for API roles (lessons.md; AGENTS.md Migrations rule). Current code already complies.

### F3 — Plan text is out of date in three places

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/admin-only-access/plan.md (Phase 1 §1–2, Phase 2 §2)
- **Detail**: The implementation deliberately departed from the plan's contracts, but the plan still describes the original version:
  1. Phase 1 §2 says `[auth.email] enable_signup = false`. Following it disables email sign-in entirely; the code keeps it `true`.
  2. Phase 1 §1 says revoke insert/update/delete (+ select from anon); the code does `revoke all` + `grant select`, which also closes TRUNCATE.
  3. Phase 2 §2 says `index.astro` frontmatter; the code uses a `GET` endpoint in `src/pages/index.ts`, because the ESLint `no-misused-promises` rule crashes on a top-level `return` in Astro frontmatter.

  Anyone reusing the plan as a reference (or `/10x-archive` readers) would reintroduce item 1.

- **Fix**: Append an "Implementation notes" section to plan.md (before `## Progress`) recording the three deviations and why; leave Phase blocks and Progress titles untouched.
- **Decision**: FIXED — "Implementation Notes" section added to plan.md before ## Progress (also records the CI Node pin)

### F4 — UI checks were verified over HTTP, never visually

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: plan.md Progress 2.6–2.10, 3.8
- **Detail**: The manual checks were run by the agent with curl scripts (status codes, redirects, HTML text matches) and accepted by the user. Nobody has looked at the restyled `Topbar`, `/dashboard` and `/admin` in a browser, including at phone width (PRD NFR: mobile browsers).
- **Fix**: One quick browser pass on `npm run dev` with a local `.dev.vars`, at desktop and phone width.
- **Decision**: FIXED — phone-width check (375 px, headless Chrome screenshots) found the top bar overflowing to 438 px; fixed in Topbar.astro (stacks below sm, wrapping links, truncated email), Layout.astro (viewport initial-scale=1), dashboard/admin cards (full width up to max-w-md, smaller padding/heading on phones, email wraps). Verified no horizontal overflow at 375 px and 1280 px.

### F5 — README puts the service-role key on the command line

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: README.md ("Hosted Supabase setup", step 3)
- **Detail**: The example `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=<secret key> npm run create-admin -- …` leaves the hosted project's RLS-bypassing key in shell history. The script already reads `.env`.
- **Fix**: Change step 3 to "add `SUPABASE_SERVICE_ROLE_KEY` to `.env` (scripts only), run `npm run create-admin -- <email>`, then remove the key".
- **Decision**: FIXED — README step 3 now uses .env temporarily; inline key warned against
