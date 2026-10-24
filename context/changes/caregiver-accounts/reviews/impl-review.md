<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Caregiver Accounts

- **Plan**: context/changes/caregiver-accounts/plan.md
- **Scope**: Full plan (Phases 1–5 of 5), git range 8b49d07..c712073
- **Date**: 2026-10-24
- **Verdict**: NEEDS ATTENTION (all 7 findings fixed during triage, 2026-10-24)
- **Findings**: 0 critical, 3 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

Automated criteria re-run on 2026-10-24: lint pass, `astro check` 0 errors, build pass, `supabase test db` 72/72; CI and deploy run 40128014549 green (smoke included). Every Progress row is checked, and the manual rows have the user's confirmation, including the production account test.

Dropped during verification: the production password policy (the production account test in 5.5 proved the generated password is accepted), and the one-time `profiles.email` copy, which the plan puts under "What We're NOT Doing".

## Findings

### F1 — A hung or cancelled create can leave an unusable account

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/lib/email.ts:82, src/lib/services/accounts.ts:127-165
- **Detail**: The Resend `fetch` has no timeout, and the rollback (`deleteUser`) runs inline in the request. If Resend hangs, the admin's request hangs too. If the admin then closes the tab, the Worker most likely cancels the handler before the rollback runs (that the runtime cancels is plausible, not verified). The result is an auth user with a named profile and no email. A retry then reports "Konto z tym adresem e-mail już istnieje.", and with no delete or reset in the app yet (S-09), only the Supabase dashboard can fix it. Errors that are returned rather than thrown are rolled back correctly.
- **Fix A ⭐ Recommended**: Add `signal: AbortSignal.timeout(10_000)` to the email fetch, so a hung Resend call becomes an ordinary failure that is rolled back. Also add a README note on removing a leftover account (Supabase → Authentication → Users).
  - Strength: A one-line change that turns the hang into the failure path smoke already exercises, which lands in the existing `catch`.
  - Tradeoff: Doesn't cover a tab closed during the few hundred ms of normal processing.
  - Confidence: HIGH — `AbortSignal.timeout` is supported in Workers, and the `catch` already maps it to SEND_FAILED.
  - Blind spot: Resend's normal latency hasn't been measured; 10 s is a generous guess.
- **Fix B**: Fix A, plus running the rollback through the Worker's `waitUntil`, so it survives a cancelled request.
  - Strength: Closes the cancellation window entirely.
  - Tradeoff: Ties the service to the Cloudflare runtime context (passed down from the route) and adds a code path the smoke test can't exercise.
  - Confidence: MED — how Astro 7 exposes the Cloudflare context needs checking.
  - Blind spot: Whether workerd cancels on disconnect at all for this adapter.
- **Decision**: FIXED (Fix A): `AbortSignal.timeout(10_000)` on the send fetch (`src/lib/email.ts`) and a recovery note in README → Email (Resend)

### F2 — Service-role user creation relies only on the middleware guard

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/services/accounts.ts:120-127
- **Detail**: `auth.admin.createUser` runs with the RLS-bypassing key before any RLS-checked step. Only `ADMIN_ROUTES` covering `/api/admin` stops a caregiver, and that guard is correct today. If it ever regressed, a caregiver could create auth users. The RLS-bound profile update would then fail and roll back, and no email would go out, so the damage is limited. AGENTS.md says "Enforce in RLS policies, not only the UI".
- **Fix**: Before creating the admin client, call `supabase.rpc("is_admin")` with the admin's own client and fail closed (log and return an error) unless it returns true.
- **Decision**: FIXED: `createCaregiver` checks `is_admin()` through the caller's own session before touching the service-role client and fails closed (`account_admin_check_failed` on error)

### F3 — pgTAP doesn't cover a caregiver writing another profile or a workshop

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: supabase/tests/database/profiles_rls.test.sql:91-99
- **Detail**: The plan asks for a test that "a caregiver can't update their own or anyone's profile". Only caregiver 1 updating their own `first_name` (0 rows) and own `email` (42501) are tested. Nothing tests caregiver 1 updating caregiver 2, or a caregiver setting `workshop_room_id`, which is the column that matters most: a caregiver must not choose their own workshop.
- **Fix**: Add two assertions as caregiver 1: updating caregiver 2's `first_name` affects 0 rows, and updating their own `workshop_room_id` affects 0 rows (or leaves the value unchanged).
- **Decision**: FIXED: two assertions added (a caregiver can't choose their own workshop, or change another caregiver's name); profiles 33/33, suite 74/74

### F4 — Concurrent archive and assign can leave a caregiver on an archived workshop

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261024154416_add_caregiver_profile_fields.sql:49-77, 109-127
- **Detail**: At READ COMMITTED, assigning workshop X while X is being archived in a concurrent transaction can commit both. The check sees X as active, and the unassign update doesn't see the uncommitted assignment. The foreign key's `FOR KEY SHARE` doesn't block an `archived_at` update. With one admin this takes two tabs submitting at the same moment.
- **Fix**: In `check_profile_workshop`, read the room `for share` (a new expand-only migration), or accept it as a known edge case.
- **Decision**: FIXED: migration `20261024202429_lock_room_in_profile_workshop_check.sql` reads the room `for share`. Both race orders were reproduced with two concurrent sessions on the local stack: assign-then-archive ends unassigned; archive-then-assign is refused with `profile_room_archived`

### F5 — Logged fields differ slightly from the plan's logging contract

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/lib/email.ts:89-92, src/lib/services/accounts.ts:163
- **Detail**: On a network error, `email_send_failed` logs `error.message`; the plan says `{ transport, status }` only. `account_email_failed` logs `{ userId }` rather than transport and status (`email_send_failed` logs those separately). Neither logs personal data: a fetch error message carries no address.
- **Fix**: Keep the code and add a line to the plan's "Critical Implementation Details" describing what is actually logged (or drop `message` from the email log).
- **Decision**: FIXED: the plan's "Deviations and Review Fixes" addendum records the fields actually logged (code unchanged)

### F6 — `/workshop` queries Supabase from the page instead of a service

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/pages/workshop.astro:19-31
- **Detail**: AGENTS.md puts business logic in `src/lib/services/`. The page builds its own profile and room query. `admin/index.astro` already did the same before this change, so this is minor. S-04 will expand this page considerably.
- **Fix**: Move the lookup into a `getOwnWorkshop(supabase, userId)` service when S-04 reworks the page (no change now).
- **Decision**: FIXED: lookup moved to `getOwnWorkshopName()` in `src/lib/services/accounts.ts`; `workshop.astro` calls it

### F7 — Implementation deviations are not recorded in the plan

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/caregiver-accounts/plan.md (Phase 4, Phase 5)
- **Detail**: Four deviations were explained to the user but never written into the plan:
  - sign-in redirects via `landingPath()` (`src/lib/landing.ts`) instead of through `/`;
  - the admin's redirect away from `/workshop` lives in the middleware;
  - the room page warns that archiving a workshop unassigns its caregivers (`src/pages/admin/rooms/[id].astro`);
  - smoke uses `@example.com` addresses.
  The archived plan will be read as the record of what shipped.
- **Fix**: Add a short "Deviations" addendum to the plan before archiving.
- **Decision**: FIXED: "Deviations and Review Fixes" addendum added to plan.md, above Progress
