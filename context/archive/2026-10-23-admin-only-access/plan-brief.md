# Admin-only Access and Roles — Plan Brief

> Full plan: `context/changes/admin-only-access/plan.md`

## What & Why

Anyone can currently create an account in SDS, through the starter's sign-up page or by calling Supabase's sign-up endpoint directly with the public key. That breaks the product's "no public sign-up" rule. This change closes both paths and introduces the two roles the PRD defines: a single `admin` (the manager) and `caregiver`. The database (row-level security) and the route guard both enforce them, so every later slice has a role to write its access rules against.

## Starting Point

The app is the unmodified 10x Astro Starter auth flow: sign-up, sign-in, a `/dashboard` protected only by "signed in or not", and no database tables at all. The smoke test and CI create their test user through the very sign-up endpoint we are removing.

## Desired End State

No visitor can create an account. The manager's account is created once by the developer with `npm run create-admin`, and a generated password is printed for hand-over. Every user has a role. Caregivers can't open admin pages or read other people's profiles, and nobody can promote themselves. A stub `/admin` page proves the guard works. CI proves the lock-down and the role rules on every push.

## Key Decisions Made

| Decision                 | Choice                                                               | Why (1 sentence)                                                                           |
| ------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Where roles live         | `public.profiles` table + `is_admin()` SQL helper                    | Role changes apply instantly, and S-02's workshop assignment can live on the same row.     |
| Single admin             | Partial unique index on `profiles(role) where role = 'admin'`        | The database guarantees "one admin", whatever code runs.                                   |
| Admin account creation   | One-off `npm run create-admin -- <email>` using the service-role key | The same repeatable step works locally, in CI and in production, with no hand-written SQL. |
| Admin password hand-over | Generated, printed once in the terminal                              | No email service exists until S-02, and the password never touches files or git.           |
| User with no profile     | Fail closed: sign out, show "no access" message                      | No path lets an unknown account see anything; RLS already denies them.                     |
| Profile visibility       | Caregiver reads own row; admin reads all; no API writes              | Least privilege; self-promotion is impossible.                                             |
| Admin area now           | Stub `/admin` page + `/admin`, `/api/admin` guard in middleware      | The guard is exercised today; S-01 and S-02 drop their screens straight in.                |
| Starter cleanup          | Delete sign-up, `/` redirects, zod on sign-in; no rebrand            | Removes the page advertising sign-up and closes the zod gap without unrelated UI work.     |
| Test approach            | pgTAP RLS tests + smoke via Admin API users with negative checks     | Proves the policies in SQL and the routes over HTTP on every CI run.                       |

## Scope

**In scope:**

- First migration: role enum, `profiles`, auto-create trigger, backfill, `is_admin()`, RLS, single-admin index
- Supabase sign-up disabled locally (config) and documented for the hosted project
- Removal of sign-up pages, endpoint, form, links and the starter home page
- Role-aware, fail-closed middleware; `/admin` stub; role shown on dashboard
- zod validation on sign-in
- `create-admin` script, rewritten smoke test, CI wiring, README/AGENTS.md updates

**Out of scope:**

- Creating caregiver accounts, emailing passwords, workshop assignment (S-02)
- Password reset (S-09), account deactivation (parked)
- Rebrand or translation of the UI
- Applying the migration to a hosted project (waits for F-02 to provision production)

## Architecture / Approach

Bottom-up. The migration creates `profiles`, and an `auth.users` trigger gives every new user a `caregiver` row. RLS uses `is_admin()` (a `security definer` function, which avoids policy recursion). The middleware reads the user's own profile row through RLS, stores `locals.role`, signs out users without a row, and guards `/admin` and `/api/admin`. Node scripts (`create-admin`, `smoke`) use the service-role key from `.env` or the CI step's environment. The key never reaches the app runtime.

## Phases at a Glance

| Phase                                    | What it delivers                                                           | Key risk                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1. Database roles and Supabase lock-down | Migration, RLS, pgTAP tests, sign-up disabled in local Supabase            | RLS recursion or a missing grant/revoke letting a caregiver write roles     |
| 2. App lock-down and role guard          | Sign-up gone, `/` redirect, zod sign-in, role-aware middleware, `/admin`   | Fail-closed logic logging users out on a transient database error           |
| 3. Admin bootstrap, smoke test and docs  | `create-admin`, new smoke test, CI wiring, README/AGENTS.md, rollout steps | Service-role key leaking into `.dev.vars`; smoke clashing with a real admin |

**Prerequisites:** Docker + local Supabase CLI (`npx supabase start`) working; no other roadmap items needed.
**Estimated effort:** ~2–3 sessions across 3 phases.

## Open Risks & Assumptions

- The hosted Supabase project may not exist yet (roadmap F-02 unknown). Hosted rollout is documented, not executed, here.
- The manager can't change her printed password until a password flow exists (S-09). Accepted for MVP.
- Assumes the manager is the only admin for the MVP. Changing that means dropping the unique index.
- Middleware adds one small query per signed-in request. Fine at facility scale.

## Success Criteria (Summary)

- No route, link or Supabase endpoint lets a stranger create an account, and CI fails if one reappears.
- The manager's admin account can be created with one command, and she alone reaches `/admin`.
- A caregiver can neither open admin pages nor promote themselves, as proven by the database tests and the smoke test.
