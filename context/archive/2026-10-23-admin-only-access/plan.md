# Admin-only Access and Roles Implementation Plan

## Overview

Remove public sign-up end to end — the app's sign-up pages and endpoint **and** Supabase's own `/auth/v1/signup` — and introduce two roles, `admin` (the manager, exactly one) and `caregiver`, stored in a `public.profiles` table. The database's row-level security (RLS) and the route guard in `src/middleware.ts` both enforce the roles. Give the developer a repeatable `npm run create-admin` step to create the manager's account in any environment, and rewrite the smoke test so CI proves both the lock-down and the role guard on every push.

This is roadmap item F-01. It unlocks S-01 (admin-only room and participant editing) and S-02 (admin-created accounts), and it sets the per-role RLS pattern (`public.is_admin()`) that every later slice reuses.

## Current State Analysis

- Public sign-up is live in the app: `src/pages/api/auth/signup.ts` calls `supabase.auth.signUp`, `src/pages/auth/signup.astro` renders `src/components/auth/SignUpForm.tsx`, and `src/pages/auth/confirm-email.astro` is the post-sign-up page. Sign-up is linked from `src/components/Topbar.astro:27`, `src/components/Welcome.astro:36`, `src/pages/auth/signin.astro:17`, and listed in `README.md:146-147`.
- Public sign-up is also live in Supabase itself: `supabase/config.toml:169` (`[auth] enable_signup = true`) and `:204` (`[auth.email] enable_signup = true`). Anyone holding the anon key (it's public by design) can create an account by calling `/auth/v1/signup` directly, so removing the app routes alone does not close the hole.
- There is no role model. There are no migrations (no `supabase/migrations/`), no tables, no `src/types.ts`. `App.Locals` (`src/env.d.ts`) carries only `user`. `src/middleware.ts` protects `/dashboard` by "signed in or not" only.
- `src/pages/api/auth/signin.ts` reads form fields with `as string` casts and no zod validation, which breaks the AGENTS.md "validate input with zod" hard rule. `zod` is not a dependency yet. A successful sign-in redirects to `/`, which renders the starter marketing page (`src/components/Welcome.astro`) that advertises sign-up.
- `scripts/smoke.mjs:42` creates its test user through `/api/auth/signup`. CI (`.github/workflows/ci.yml`, `smoke` job) starts a local Supabase, writes `API_URL`/`ANON_KEY` into `.env` and `.dev.vars`, and runs the smoke test. Once sign-up is gone, this flow breaks.
- `README.md:115` says "No database tables or migrations are required". That stops being true with this change.

## Desired End State

- No route, link, form or Supabase endpoint lets an unauthenticated visitor create an account. `/auth/signup`, `/api/auth/signup` and `/auth/confirm-email` return 404; a direct `POST /auth/v1/signup` against Supabase is rejected.
- Every auth user has exactly one `public.profiles` row with `role` of `admin` or `caregiver`. New users get `caregiver` automatically. The database allows at most one `admin`.
- RLS on `profiles`: a caregiver reads only their own row; the admin reads all rows; nobody can insert, update or delete profiles through the API. Only the trigger and the service role write them, so no one can promote themselves.
- `public.is_admin()` exists as the reusable helper for admin-only RLS policies in later slices.
- The middleware resolves `Astro.locals.role`. A signed-in user without a profile is signed out and sent to sign-in with a "no access" message. `/admin/*` pages redirect caregivers to `/dashboard`; `/api/admin/*` returns 403 for caregivers. A stub `/admin` page exists.
- `/` redirects to `/dashboard` (signed in) or `/auth/signin` (anonymous). Sign-in validates its input with zod and lands on `/dashboard`.
- `npm run create-admin -- <email>` creates the single admin with a generated password printed once, and refuses to run if an admin already exists.
- `npm run smoke` (locally and in CI) proves the lock-down, the caregiver deny path, the admin allow path and the fail-closed path. `npx supabase test db` (locally and in CI) proves the RLS policies directly.

**Verify by:** `npx supabase db reset && npx supabase test db`, `npm run lint && npx astro check && npm run build`, `npm run smoke` against `npm run preview`, and the CI run on the PR.

### Key Discoveries:

- `supabase/config.toml:169` and `:204`: sign-up must be disabled in both `[auth]` and `[auth.email]`. This affects only the local stack; the hosted project needs the dashboard toggle (Authentication → Sign In / Providers → "Allow new users to sign up" off). With sign-up off, `auth.admin.createUser` (service role) still works, so both create-admin and S-02 keep working.
- `src/middleware.ts:19`: route matching uses a bare `startsWith`, so `/admin` would also match `/administrator`. The new matcher should be segment-aware.
- `scripts/smoke.mjs:1-2`: the smoke test is deliberately dependency-free (raw `fetch`, own cookie jar). Keep it that way and call the Supabase Admin/REST APIs with `fetch`.
- `.github/workflows/ci.yml` (smoke job): `.env` is copied verbatim to `.dev.vars`, which the app runtime reads. The service-role key must not travel that path.
- `src/components/Topbar.astro` is used only by `Welcome.astro`. It survives as the header for `/dashboard` and `/admin`; `Welcome.astro` is deleted with the home page.
- `src/lib/config-status.ts` / `Layout.astro` show a banner when `SUPABASE_URL`/`SUPABASE_KEY` are missing. This is unrelated to roles and left alone.

## What We're NOT Doing

- Creating caregiver accounts from the app, emailing passwords, or assigning workshops (S-02).
- Password reset or password change (S-09).
- Account deactivation (parked in the roadmap).
- Rebranding, restyling or translating the sign-in/dashboard pages (deferred to the first real screen). New copy matches the existing English pages.
- Adding a service-role Supabase client to the app runtime or `SUPABASE_SERVICE_ROLE_KEY` to the `astro:env` schema (S-02 needs it; this change uses the key only from Node scripts).
- Generating Supabase TypeScript database types (`supabase gen types`). This change has a single one-column query; a hand-written `UserRole` type is enough.
- Applying migrations to, or creating the admin in, a hosted Supabase project. That depends on F-02 (`production-deploy-pipeline`) provisioning production. This change documents the order of steps in the README.
- Facility/tenant scoping (single-facility hard rule).

## Implementation Approach

Build bottom-up so each layer can be verified before the next depends on it:

1. **Database first.** The migration creates the role model and RLS. pgTAP tests prove the policies at the SQL level, before any app code relies on them, which fits "enforce in RLS, not only the UI". Sign-up is disabled in local config in the same phase, so the database lock-down is complete on its own.
2. **App second.** Delete the sign-up surface, make the middleware role-aware and fail closed, and add the `/admin` stub so the guard has something real to protect.
3. **Bootstrap and proof last.** The create-admin script, the rewritten smoke test and the CI wiring tie it together, and the docs describe the new reality, including the hosted rollout order.

## Critical Implementation Details

**RLS recursion.** The `profiles` select policy must not query `profiles` directly to find out whether the caller is admin, because that recursion fails. `public.is_admin()` must be `security definer` with `set search_path = ''`, owned by `postgres`, and policies should call it wrapped as `(select public.is_admin())` so Postgres evaluates it once per statement, not once per row.

**Fail-closed sign-out ordering.** In the middleware, call `supabase.auth.signOut()` **before** `context.redirect(...)`. The SSR client clears the session via `context.cookies`, and Astro attaches those cookies to the redirect response. Only a confirmed missing profile row signs the user out. If the profile query itself errors, the user is still denied access (redirected to sign-in with a generic error), but the session is kept, so a transient database hiccup doesn't log everyone out.

**Smoke test vs. a real local admin.** The single-admin unique index means the smoke test cannot create a second admin when the developer has already run `create-admin` locally. In that case the smoke test reports the admin-path steps as `SKIP`. They are never skipped in CI, because CI always starts from a fresh database. Smoke users are deleted in a `finally` so repeated local runs leave no residue.

**Service-role key handling.** `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS. It lives only in the developer's `.env` (read by Node scripts via `--env-file-if-exists`) and in the CI smoke step's environment. It is never written to `.dev.vars` and never added to `astro.config.mjs`'s env schema. Newer Supabase projects issue `sb_secret_…` keys instead of the legacy service-role JWT; the Admin API accepts either, so the variable name stays the same.

## Phase 1: Database Roles and Supabase Lock-down

### Overview

Create the first migration (role enum, `profiles`, auto-create trigger, backfill, `is_admin()`, RLS, single-admin index), disable sign-up in the local Supabase config, add pgTAP tests that prove the policies, and add the shared `UserRole` type.

### Changes Required:

#### 1. Roles migration

**File**: `supabase/migrations/20261023200000_create_profiles_and_roles.sql`

**Intent**: Introduce the role model every later slice builds on, with RLS enabled and least-privilege policies from the start.

**Contract**:

- Enum `public.app_role` with values `'admin'`, `'caregiver'`.
- Table `public.profiles`: `id uuid primary key references auth.users (id) on delete cascade`, `role public.app_role not null default 'caregiver'`, `created_at timestamptz not null default now()`. No name, email or other personal fields (S-02 adds what it needs).
- Partial unique index enforcing a single admin: unique on `(role)` where `role = 'admin'`.
- Trigger function `public.handle_new_user()` (`security definer`, `set search_path = ''`) plus an `after insert on auth.users` trigger that inserts a `profiles` row with the default role.
- Backfill: insert a `caregiver` profile for every existing `auth.users` row that lacks one (local databases may already hold old smoke users).
- Function `public.is_admin() returns boolean` (`language sql stable security definer set search_path = ''`): true when a `profiles` row exists for `auth.uid()` with `role = 'admin'`. Revoke execute from `public` and `anon`; grant to `authenticated`.
- `alter table public.profiles enable row level security`.
- Policy `profiles_select_own_or_admin`: `for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()))`. No policies for `anon`, and no insert/update/delete policies for any role.
- Revoke `insert, update, delete` on `public.profiles` from `anon, authenticated`, and revoke `select` from `anon`. Belt-and-braces on top of the missing policies, so the intent is explicit in the schema.
- Header comment explaining the role model and pointing to `is_admin()` as the pattern for later admin-only policies.

#### 2. Disable sign-up in local Supabase

**File**: `supabase/config.toml`

**Intent**: Close Supabase's own public sign-up endpoint for the local stack (and therefore CI).

**Contract**: `[auth] enable_signup = false` and `[auth.email] enable_signup = false`. Update the inline comments to say sign-up is disabled on purpose (AGENTS.md "No public sign-up") and that the hosted project needs the matching dashboard toggle. Leave `enable_confirmations` unchanged.

#### 3. Database tests for the RLS policies

**File**: `supabase/tests/database/profiles_rls.test.sql`

**Intent**: Prove at the SQL level that the policies do what the plan claims, so later slices can copy both the policy pattern and the test pattern.

**Contract**: One pgTAP file (`begin; create extension if not exists pgtap with schema extensions; select plan(n); … select * from finish(); rollback;`). It creates throwaway users by inserting into `auth.users` and impersonates them with `set local role authenticated` and `set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}'`. Assertions:

- RLS is enabled on `public.profiles`.
- Inserting an `auth.users` row creates a `caregiver` profile (trigger).
- A caregiver sees exactly one row (their own) when several profiles exist.
- A caregiver's `update profiles set role = 'admin'` on their own row is rejected (`throws_ok`, permission denied) and the role stays `caregiver`.
- A caregiver's insert and delete on `profiles` are rejected.
- `public.is_admin()` returns false for a caregiver and true for the admin.
- The admin sees all rows.
- Making a second user `admin` (as `postgres`) fails with unique violation `23505`.
- `anon` cannot select from `profiles`.

#### 4. Shared role type

**File**: `src/types.ts` (new)

**Intent**: One TypeScript source for the role names, mirroring the `app_role` enum.

**Contract**: `export type UserRole = "admin" | "caregiver";` plus a small `isUserRole(value: unknown): value is UserRole` guard for narrowing the untyped query result in the middleware.

### Success Criteria:

#### Automated Verification:

- Migration applies cleanly on a fresh local database: `npx supabase db reset`
- RLS database tests pass: `npx supabase test db`
- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`

#### Manual Verification:

- A direct sign-up call against local Supabase is rejected: `curl -X POST "$SUPABASE_URL/auth/v1/signup" -H "apikey: $SUPABASE_KEY" -H "Content-Type: application/json" -d '{"email":"x@example.com","password":"Passw0rd!x"}'` returns an error (signups disabled), and no user appears in Studio
- Studio shows `public.profiles` with RLS enabled, one select policy, and the single-admin index

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: App Lock-down and Role Guard

### Overview

Delete the sign-up surface from the app, redirect `/`, validate sign-in with zod, make the middleware role-aware and fail closed, guard `/admin` and `/api/admin`, and add a stub admin page.

### Changes Required:

#### 1. Remove the sign-up surface

**Files**: delete `src/pages/api/auth/signup.ts`, `src/pages/auth/signup.astro`, `src/pages/auth/confirm-email.astro`, `src/components/auth/SignUpForm.tsx`, `src/components/Welcome.astro`

**Intent**: No route, component or link for self-registration remains in the app.

**Contract**: After deletion, `git grep -n -i -E "auth/signup|confirm-email|SignUpForm|Sign up"` over `src/` returns nothing. Remove the "Don't have an account? Sign up" paragraph from `src/pages/auth/signin.astro`. Check whether the shared auth components (`FormField`, `PasswordToggle`, `ServerError`, `SubmitButton`) are still used by `SignInForm.tsx`. They are, so they stay.

#### 2. Home page redirect

**File**: `src/pages/index.astro`

**Intent**: Replace the starter marketing page with a plain entry point.

**Contract**: Frontmatter returns `Astro.redirect("/dashboard")` when `Astro.locals.user` is set, otherwise `Astro.redirect("/auth/signin")`. No markup.

#### 3. Sign-in validation and redirects

**Files**: `src/pages/api/auth/signin.ts`, `src/pages/api/auth/signout.ts`, `package.json`

**Intent**: Bring the one auth endpoint we keep in line with the zod hard rule, and send users to the right place after signing in or out.

**Contract**: Add `zod` as a dependency. Sign-in parses the form data through a zod schema (`email`: trimmed, valid email; `password`: non-empty string). On parse failure it redirects to `/auth/signin?error=<message>` without calling Supabase. On success it redirects to `/dashboard` (was `/`). Sign-out redirects to `/auth/signin` (was `/`).

#### 4. Role-aware middleware

**Files**: `src/middleware.ts`, `src/env.d.ts`

**Intent**: Make the route guard know the user's role, fail closed for accounts without one, and keep caregivers out of admin routes.

**Contract**:

- `App.Locals` gains `role: import("@/types").UserRole | null`.
- After `getUser()`, if a user exists, select `role` from `profiles` where `id = user.id` with `.maybeSingle()` (RLS lets a user read their own row), narrow it with `isUserRole`, and set `locals.role`.
- User exists but no profile row: `signOut()`, then redirect to `/auth/signin?error=` with "Your account has no access. Contact the administrator." This applies on any route.
- Profile query errors: deny (redirect to `/auth/signin?error=` with a generic "Could not verify your access" message) without signing out.
- `PROTECTED_ROUTES = ["/dashboard", "/admin"]`. Anonymous users are redirected to `/auth/signin` (unchanged behaviour).
- `ADMIN_ROUTES = ["/admin", "/api/admin"]`. For a non-admin, paths under `/api/` return `403` with a JSON `{ error: "Forbidden" }`, and page paths redirect to `/dashboard`.
- Route matching is segment-aware: `path === route || path.startsWith(route + "/")`.

#### 5. Admin stub page and shared header

**Files**: `src/pages/admin/index.astro` (new), `src/components/Topbar.astro`, `src/pages/dashboard.astro`

**Intent**: Give the admin guard a real page to protect today, so S-01 and S-02 drop their screens straight into `/admin`, and show users which role they hold.

**Contract**:

- `/admin` renders inside `Layout` with `Topbar`, a heading "Administration", and one line saying rooms, participants and accounts will be managed here. It keeps the existing visual style (the starter's `bg-cosmic` card).
- `Topbar` drops the anonymous "Sign in / Sign up" branch (every page using it is protected). It shows the user's email and role, a Dashboard link, an "Administration" link only when `role === "admin"`, and Sign out. Conditional classes use `cn()`.
- `dashboard.astro` uses `Topbar` and drops its own inline sign-out form.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`
- Build succeeds: `npm run build`
- No sign-up references remain in the app: `git grep -n -i -E "auth/signup|confirm-email|SignUpForm|sign up" -- src` prints nothing
- RLS database tests still pass: `npx supabase test db`

#### Manual Verification:

- With `npm run dev`: anonymous `/` redirects to `/auth/signin`; `/auth/signup` shows 404; the sign-in page has no sign-up link
- Submitting sign-in with an empty or malformed email shows the validation error from the server (test with client validation bypassed, e.g. via curl)
- A caregiver created in Studio (Authentication → Add user) signs in, lands on `/dashboard` seeing their email and role "caregiver", has no Administration link, and visiting `/admin` bounces them to `/dashboard`
- After setting that user's role to `admin` in Studio's SQL editor, the Administration link appears and `/admin` renders
- After deleting a signed-in user's `profiles` row in Studio, their next page load signs them out and shows the "no access" message on the sign-in page

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Admin Bootstrap, Smoke Test and Rollout Docs

### Overview

Add the `create-admin` script, rewrite the smoke test around Admin-API-created users with negative checks, wire the service-role key and database tests into CI, and update README and AGENTS.md (including the hosted-project rollout order).

### Changes Required:

#### 1. Create-admin script

**Files**: `scripts/create-admin.mjs` (new), `package.json`, `.env.example`

**Intent**: Give the developer one repeatable, auditable step to create the manager's admin account locally, in CI or in production, without hand-written SQL or committed passwords.

**Contract**:

- `npm run create-admin -- <email>` maps to `node --env-file-if-exists=.env scripts/create-admin.mjs`. It requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; if either is missing it exits non-zero with a clear message.
- It validates the email argument with zod and uses `@supabase/supabase-js` with the service-role key (`auth: { persistSession: false }`).
- It aborts without changes if a `profiles` row with `role = 'admin'` already exists, or if a user with that email already exists.
- It generates the password with `crypto.randomBytes(18).toString("base64url")`, calls `auth.admin.createUser({ email, password, email_confirm: true })`, then updates that user's profile to `role = 'admin'`. If the role update fails, it deletes the just-created user so no orphan caregiver account is left behind.
- On success it prints the email and the password **once**, with a note to hand the password to the admin in person.
- `.env.example` gains a commented `SUPABASE_SERVICE_ROLE_KEY=###` line marked "scripts only — never copy into .dev.vars or the astro env schema".

#### 2. Smoke test rewrite

**Files**: `scripts/smoke.mjs`, `package.json`

**Intent**: Prove the lock-down, the role guard and the fail-closed path against a running server on every CI run, still with zero dependencies.

**Contract**:

- `npm run smoke` maps to `node --env-file-if-exists=.env scripts/smoke.mjs`. It reads `BASE_URL`, `SUPABASE_URL`, `SUPABASE_KEY` (anon) and `SUPABASE_SERVICE_ROLE_KEY`; if any Supabase variable is missing it fails fast.
- Small helpers: `adminCreateUser(email, password)` (`POST {SUPABASE_URL}/auth/v1/admin/users` with `email_confirm: true`), `adminDeleteUser(id)`, and `serviceRest(method, path, body)` for `profiles` reads and updates via `{SUPABASE_URL}/rest/v1/…`. All use `apikey` and `Authorization: Bearer` set to the service-role key.
- Steps (each prints PASS/FAIL/SKIP as today):
  1. Anonymous `/` → 302 `/auth/signin`.
  2. Anonymous `/dashboard` → 302 `/auth/signin`.
  3. Anonymous `/admin` → 302 `/auth/signin`.
  4. `GET /auth/signup` → 404.
  5. `POST /api/auth/signup` → 404.
  6. Direct `POST {SUPABASE_URL}/auth/v1/signup` with the anon key → non-2xx.
  7. Sign-in with an invalid email → 302 `/auth/signin?error=`.
  8. Caregiver (created via the Admin API): wrong password → 302 `/auth/signin?error=`.
  9. Caregiver: correct password → 302 `/dashboard`.
  10. Caregiver: `/dashboard` → 200.
  11. Caregiver: `/admin` → 302 `/dashboard`.
  12. Caregiver: sign-out → 302 `/auth/signin`, then `/dashboard` → 302 `/auth/signin`.
  13. Admin path, only if no admin exists (else SKIP): create a user, promote via `serviceRest`, sign in → 302 `/dashboard`, `/admin` → 200, then sign out.
  14. Fail-closed path: create a user and delete their profile via `serviceRest`. Sign in → 302 `/dashboard`; `/dashboard` → 302 `/auth/signin?error=`; `/dashboard` again → 302 `/auth/signin`.
- Each signed-in persona uses its own cookie jar. All created users are deleted in a `finally` block.
- Update the header comment to describe the new prerequisites (running server, local or cloud Supabase, service-role key).

#### 3. CI wiring

**File**: `.github/workflows/ci.yml`

**Intent**: Run the database tests and give the smoke step the service-role key without leaking it into the app runtime.

**Contract**: In the `smoke` job, extend the `supabase status -o env` grep to also capture `SERVICE_ROLE_KEY`. Add a `supabase test db` step after Supabase starts. In the smoke run step, `source supabase.env` and export `SUPABASE_URL`, `SUPABASE_KEY` and `SUPABASE_SERVICE_ROLE_KEY` into the step's environment only. The `.env` / `.dev.vars` written for build and preview keep only `SUPABASE_URL` and `SUPABASE_KEY`.

#### 4. Documentation

**Files**: `README.md`, `AGENTS.md`

**Intent**: Make the docs match the new reality, so the next agent or developer neither restores sign-up nor writes an RLS policy without the role helper.

**Contract**:

- **README**: remove the `/auth/signup` and `/auth/confirm-email` rows from the routes table and add `/admin`. Replace "No database tables or migrations are required" with a short note on migrations (`npx supabase db reset`) and database tests (`npx supabase test db`). Add a "Creating the admin account" section (`npm run create-admin -- <email>`, needs `SUPABASE_SERVICE_ROLE_KEY`). Add a "Hosted Supabase setup" checklist in this order: (1) turn off "Allow new users to sign up" in the dashboard, (2) `npx supabase link` + `npx supabase db push`, (3) `npm run create-admin -- <natalia's email>` with the hosted URL and service key, (4) hand over the printed password. Update the smoke-test section with its new environment needs.
- **AGENTS.md**: delete the "Starter leftovers …" bullet. Under Project structure, add one bullet: roles live in `public.profiles.role` (`admin` | `caregiver`); admin-only RLS policies call `(select public.is_admin())`; admin-only routes go under `/admin` and `/api/admin` and are guarded in `src/middleware.ts`. Under Commands, add `npm run create-admin -- <email>` and `npx supabase test db`. Under Testing, mention the pgTAP tests in `supabase/tests/database/` and that `npm run smoke` now needs `SUPABASE_SERVICE_ROLE_KEY`.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`
- Build succeeds: `npm run build`
- RLS database tests pass: `npx supabase test db`
- Smoke test passes against the production preview on a fresh local database: `npx supabase db reset`, then `npm run build && npm run preview -- --port 4321` and `BASE_URL=http://localhost:4321 npm run smoke`
- `create-admin` refuses a second admin: running `npm run create-admin -- second@example.com` after an admin exists exits non-zero and creates no user
- CI (`ci` and `smoke` jobs) is green on the PR to `main`

#### Manual Verification:

- On a fresh local database, `npm run create-admin -- admin@example.com` prints a password once; signing in with it reaches `/admin`
- Running `npm run smoke` a second time with that admin present passes, with the admin-path steps reported as SKIP, and leaves no smoke users behind in Studio
- README's "Hosted Supabase setup" checklist reads correctly and in the right order for whoever provisions production in F-02

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Unit Tests:

- None. The project has no unit test runner yet (AGENTS.md "Testing"), and this change adds no pure business logic that justifies introducing one.

### Integration Tests:

- **Database (pgTAP, `supabase/tests/database/profiles_rls.test.sql`)**: trigger creates caregiver profiles; caregiver sees only their own row and cannot insert, update (including self-promotion) or delete; admin sees all; `is_admin()` truth table; single-admin uniqueness; anon denied.
- **HTTP smoke (`scripts/smoke.mjs`)**: sign-up surface returns 404 and Supabase sign-up is rejected; anonymous redirects; zod rejection; caregiver allowed on `/dashboard` and denied on `/admin`; admin allowed on `/admin`; profile-less user signed out.

### Manual Testing Steps:

1. `npx supabase db reset`, `npm run dev`, open `/`: you land on the sign-in page with no sign-up link.
2. Open `/auth/signup`: 404.
3. `npm run create-admin -- admin@example.com`, sign in with the printed password: `/dashboard` shows role "admin" and an Administration link; `/admin` renders.
4. Add a caregiver in Studio, sign in as them in a private window: no Administration link; `/admin` bounces to `/dashboard`.
5. Delete the caregiver's `profiles` row in Studio and reload: signed out with the "no access" message.

## Performance Considerations

The middleware adds one small PostgREST query (`profiles.role` by primary key) per request for signed-in users, on top of the existing `getUser()` call. That's negligible for a facility with roughly a dozen staff. If it ever matters, a custom access-token hook can put the role into the JWT without changing the RLS helper.

## Migration Notes

- The migration backfills a `caregiver` profile for every existing `auth.users` row, so existing local or hosted users don't hit the fail-closed path.
- Hosted rollout order matters: disable dashboard sign-ups **before or together with** `supabase db push`, then run `create-admin`. Otherwise a stranger could sign up in the gap and receive a caregiver profile. The README checklist encodes this order.
- Rollback: drop the trigger, `public.is_admin()`, `public.profiles` and `public.app_role` in a follow-up migration, and revert the app commit. No user data outside `auth.users` is lost.

## References

- Roadmap item: `context/foundation/roadmap.md` (F-01)
- PRD: `context/foundation/prd.md` (Access Control, FR-003)
- Current guard: `src/middleware.ts:5-23`
- Current sign-up endpoint: `src/pages/api/auth/signup.ts`
- Current smoke flow: `scripts/smoke.mjs:38-58`
- CI smoke job: `.github/workflows/ci.yml`
- Local auth config: `supabase/config.toml:169`, `:204`

## Implementation Notes

Deviations from the Phase contracts above, found during implementation. The code follows these notes, not the original text.

- **Phase 1 §2, `[auth.email] enable_signup`**: keep it `true`. Setting it to `false` switches off the whole email provider, so sign-in fails with `email_provider_disabled`. Sign-up is blocked by `[auth] enable_signup = false` alone (fixed in `d80aeb7`).
- **Phase 1 §1, grants**: the migration does `revoke all on public.profiles from anon, authenticated` plus `grant select … to authenticated`, instead of revoking only insert/update/delete. Supabase's default privileges also grant TRUNCATE, which ignores RLS; the pgTAP suite asserts truncate is rejected. Recorded as a rule in `context/foundation/lessons.md`.
- **Phase 2 §2, home redirect**: implemented as a `GET` endpoint in `src/pages/index.ts` rather than `index.astro` frontmatter. ESLint's `@typescript-eslint/no-misused-promises` rule crashes on a top-level `return` in Astro frontmatter.
- **CI Node version**: both jobs use `node-version-file: .nvmrc`. The previous `node-version: 22` resolved to 22.23.3, below Astro's minimum of 22.23.4 (`3f0e674`).

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database Roles and Supabase Lock-down

#### Automated

- [x] 1.1 Migration applies cleanly on a fresh local database — bd827bc
- [x] 1.2 RLS database tests pass — bd827bc
- [x] 1.3 Linting passes — bd827bc
- [x] 1.4 Type checking passes — bd827bc

#### Manual

- [x] 1.5 Direct sign-up call against local Supabase is rejected — bd827bc
- [x] 1.6 Studio shows profiles with RLS, select policy and single-admin index — bd827bc

### Phase 2: App Lock-down and Role Guard

#### Automated

- [x] 2.1 Linting passes — d80aeb7
- [x] 2.2 Type checking passes — d80aeb7
- [x] 2.3 Build succeeds — d80aeb7
- [x] 2.4 No sign-up references remain in the app — d80aeb7
- [x] 2.5 RLS database tests still pass — d80aeb7

#### Manual

- [x] 2.6 Anonymous home redirects to sign-in; sign-up is 404 and unlinked — d80aeb7
- [x] 2.7 Server-side zod validation rejects a malformed sign-in — d80aeb7
- [x] 2.8 Caregiver lands on dashboard and is bounced from /admin — d80aeb7
- [x] 2.9 Admin sees Administration link and reaches /admin — d80aeb7
- [x] 2.10 Profile-less user is signed out with the no-access message — d80aeb7

### Phase 3: Admin Bootstrap, Smoke Test and Rollout Docs

#### Automated

- [x] 3.1 Linting passes — e4a529c
- [x] 3.2 Type checking passes — e4a529c
- [x] 3.3 Build succeeds — e4a529c
- [x] 3.4 RLS database tests pass — e4a529c
- [x] 3.5 Smoke test passes against the production preview on a fresh local database — e4a529c
- [x] 3.6 create-admin refuses a second admin — e4a529c
- [x] 3.7 CI is green on the PR to main — 3f0e674

#### Manual

- [x] 3.8 create-admin prints a password that reaches /admin — e4a529c
- [x] 3.9 Repeat smoke run skips the admin path and leaves no residue — e4a529c
- [x] 3.10 README hosted setup checklist is correct and ordered — e4a529c
