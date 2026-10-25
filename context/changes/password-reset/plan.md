# Password reset Implementation Plan

## Overview

Admin resets a caregiver's password from the account page: a new generated password is set, the user's existing sessions are ended, and the password is emailed to the user's chosen address (PRD FR-002, roadmap S-09). This is the PRD's only answer to a lost phone or a departing caregiver, so ending sessions is part of the feature.

## Current State Analysis

- Accounts are created in `createCaregiver` (`src/lib/services/accounts.ts`): admin check via `rpc("is_admin")`, service-role client from `createAdminClient()`, `generatePassword()` (`src/lib/password.ts`), `sendEmail`, rollback on failure. The email goes last because it cannot be recalled.
- `/admin/accounts/[id].astro` shows email and the edit form; `/api/admin/accounts/[id].ts` handles the edit POST. `adminAction` (`src/lib/admin-action.ts`) wraps id-scoped POST actions with flash + redirect.
- supabase-js has no "sign out user by id" admin call, so sessions need SQL (`auth.sessions`; refresh tokens cascade).
- `src/middleware.ts:37` logs every `getUser()` error except `AuthSessionMissingError` as `get_user_failed`; ended sessions return 4xx `AuthApiError`s (`session_not_found`, `refresh_token_not_found`) that would flood logs.

## Desired End State

On `/admin/accounts/[id]` the admin presses "Zresetuj hasło", confirms, and sees a notice that a new password was sent. The caregiver's devices are signed out on their next request; they sign in with the emailed password. A caregiver or anonymous caller cannot reach the endpoint or the SQL function. Verified by pgTAP, unit tests and the smoke test.

### Key Discoveries:

- Service-role use is limited to `src/lib/services/accounts.ts` (lint-enforced); the new `auth.admin.updateUserById` call belongs there.
- `adminAction` fits the route (id from params, redirect with flash).
- Lessons: revoke default grants on new objects; amend the plan if implementation deviates.

## What We're NOT Doing

- No self-service "forgot password" flow, no public endpoint, no reset links.
- No admin self-reset (a lost admin password is handled with the create-admin script / Supabase dashboard).
- No account deactivation (PRD judged it redundant).
- No change of the email address.
- No showing the new password to the admin.

## Implementation Approach

Server order: verify admin → generate password → `admin.auth.admin.updateUserById` → `end_user_sessions` RPC → email. The password change and session end come before the email; if the email fails the old password and sessions are already dead, the admin is told to reset again (the user is locked out until a retry succeeds, which is the safe side for a lost phone). A failure of the session RPC after the password change is reported as a failure with the same "reset again" message.

## Phase 1: Session-ending function

### Overview

SQL function that deletes a user's sessions, admin-only.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261027120000_end_user_sessions.sql`

**Intent**: Add `public.end_user_sessions(target uuid)`, `security definer`, fixed `search_path`, which deletes that user's rows from `auth.sessions` (refresh tokens cascade) after checking `public.is_admin()`; refuses the admin's own id and non-caregiver targets. Additive, so it works with the currently deployed code.

**Contract**: `revoke all on function ... from public, anon`; `grant execute ... to authenticated` (the body re-checks the admin). Returns void; raises a specific error code for non-admin and non-caregiver target.

#### 2. pgTAP test

**File**: `supabase/tests/database/end_user_sessions.test.sql`

**Intent**: Admin ends a caregiver's sessions (rows gone); caregiver and anon are refused; the admin's own id and unknown ids are refused; other users' sessions are untouched.

### Success Criteria:

#### Automated Verification:

- Database tests pass: `npx supabase test db`

#### Manual Verification:

- None.

---

## Phase 2: Service, route and UI

### Overview

Reset logic, endpoint and button.

### Changes Required:

#### 1. Service

**File**: `src/lib/services/accounts.ts`

**Intent**: Add `resetCaregiverPassword({ supabase, id, signInUrl })`: same admin and configuration checks as `createCaregiver`, confirm the target is a caregiver via `getCaregiver`, set the new password with `updateUserById`, call `end_user_sessions`, then send an email (new template, same style as `accountEmail`). Log failures with `logError` (codes only, no emails or passwords). Update the `supabase-admin.ts` comment to list `updateUserById`.

**Contract**: returns `ServiceResult<CaregiverAccount>`; messages in Polish: not found, not configured, email failed ("Hasło zostało zmienione, ale e-mail nie został wysłany. Zresetuj hasło ponownie."), generic save failure.

#### 2. Route

**File**: `src/pages/api/admin/accounts/[id]/reset-password.ts` (the existing `[id].ts` is moved to `[id]/index.ts` only if Astro requires it; otherwise use `[id]/reset-password.ts` beside it)

**Intent**: `POST` using `adminAction`; success redirects to `/admin/accounts/[id]` with a notice that the password was sent; failure redirects back with the error. Admin-only through the `/api/admin` guard.

#### 3. UI

**File**: `src/pages/admin/accounts/[id].astro` (+ a small React island under `src/components/admin/` only if the confirm step needs interactivity)

**Intent**: A "Zresetuj hasło" section with a confirm step explaining that the user is signed out everywhere and gets a new password by email.

#### 4. Middleware

**File**: `src/middleware.ts`

**Intent**: Treat `AuthApiError` 4xx from `getUser()` with codes `session_not_found` / `refresh_token_not_found` as expected sign-outs: no `get_user_failed` log. Other errors still log.

#### 5. Tests

**Files**: `src/lib/services/accounts.test.ts` (new, or extend an existing pattern such as `calendar-notify.test.ts`), `scripts/smoke.mjs`

**Intent**: Unit-test the service ordering (email not sent when password update fails; message on email failure). Smoke: admin resets a created caregiver, the emailed password signs in, the old password and the old session no longer work, the caregiver gets 403 on the endpoint.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Unit tests pass: `npm test`
- Build passes: `npm run build`
- Database tests pass: `npx supabase test db`
- Smoke passes: `npm run smoke`

#### Manual Verification:

- On a real device, a reset signs the caregiver out and the emailed password works.
- Confirm step is readable on a tablet; caregiver cannot see the button.

---

## Testing Strategy

### Unit Tests:

- Service step ordering and failure messages; non-admin refused; non-caregiver target refused.

### Integration Tests:

- pgTAP for the SQL function; smoke covers the HTTP flow and session end.

## Migration Notes

Additive function only; safe to deploy before the code (CI pushes migrations first).

## References

- PRD FR-002; roadmap S-09 (`context/foundation/roadmap.md`)
- Pattern: `src/lib/services/accounts.ts` (`createCaregiver`), `src/lib/admin-action.ts`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Session-ending function

#### Automated

- [x] 1.1 Database tests pass: `npx supabase test db` — 9561ea0

### Phase 2: Service, route and UI

#### Automated

- [x] 2.1 Lint passes: `npm run lint` — fe89591
- [x] 2.2 Type check passes: `npx astro check` — fe89591
- [x] 2.3 Unit tests pass: `npm test` — fe89591
- [x] 2.4 Build passes: `npm run build` — fe89591
- [x] 2.5 Database tests pass: `npx supabase test db` — fe89591
- [x] 2.6 Smoke passes: `npm run smoke` — fe89591

#### Manual

- [x] 2.7 A reset signs the caregiver out on a real device and the emailed password works — fe89591
- [x] 2.8 Confirm step is readable on a tablet; caregiver cannot see the button — fe89591

> Addendum (2.6): all password-reset smoke steps pass; the Realtime move-latency step fails on the local stack, as it did before this change.
> Addendum (impl-review F1): the README records that an already issued access token works until `jwt_expiry` after a reset.
