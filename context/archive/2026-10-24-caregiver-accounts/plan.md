# Caregiver Accounts Implementation Plan

## Overview

Roadmap item S-02 (FR-001, FR-003, FR-004). The admin creates a caregiver account in the app with a first and last name, an email address and a workshop. The app generates a password and emails it through Resend. The caregiver signs in with that password and lands straight on `/workshop`. This is the first time the app sends email and the first time the Worker holds the service-role key. S-07, S-08 and S-09 will reuse both.

## Current State Analysis

- `public.profiles` (`supabase/migrations/20261023200000_create_profiles_and_roles.sql`) holds `id`, `role` and `created_at`. Only the `handle_new_user()` trigger and the service role write it. `authenticated` has `select` only, with a caregiver seeing their own row and the admin seeing all.
- Accounts can only be created by `scripts/create-admin.mjs`. It calls `auth.admin.createUser` with the service-role key, then promotes the profile, and deletes the user if promotion fails. That rollback pattern is what this change reuses.
- AGENTS.md says `SUPABASE_SERVICE_ROLE_KEY` is "for Node scripts only: never put it in `.dev.vars` or the `astro:env` schema". The F-01 plan anticipated that S-02 would change this (`context/archive/2026-10-23-admin-only-access/plan.md:46`).
- The app has no email sending yet. The local Supabase stack runs Mailpit at `http://127.0.0.1:54324` (v1.30.2, with send and read HTTP APIs). CI starts Supabase with `-x …,mailpit,…`.
- Sign-in (`src/pages/api/auth/signin.ts:47`) always redirects to `/dashboard`. `/` (`src/pages/index.ts`) goes to `/dashboard` or `/auth/signin`.
- Rooms: archiving or re-kinding a workshop that is home to active participants is blocked by `check_room_in_use()` (`20261024120000_create_rooms_and_participants.sql:97`). Errors map to Polish through `failure()` (`src/lib/services/result.ts`), keyed by the trigger message or the SQLSTATE.
- The admin CRUD pattern to follow is `src/lib/services/rooms.ts`, `src/lib/schemas/rooms.ts`, `src/pages/api/admin/rooms/index.ts` and `src/pages/admin/rooms/*`. They use flash messages (`src/lib/flash.ts`), forms typed back on failure, zod schemas shared by browser and server, and `adminAction()` for `[id]` POSTs.
- Smoke (`scripts/smoke.mjs`) already creates users through the Admin API with random passwords, drives admin room and participant flows over HTTP, and deletes what it created in a `finally`.

## Desired End State

- `/admin/accounts` lists caregivers by name with their email and workshop, and flags anyone without a workshop ("Brak pracowni"). `/admin/accounts/new` creates a caregiver (first name, last name, email, workshop, all required). `/admin/accounts/[id]` edits name and workshop.
- On create, the caregiver receives a Polish email from the configured sender with the sign-in URL, their email and a generated password. If the email can't be sent, no account is left behind and the manager sees an error.
- A caregiver who signs in lands on `/workshop`, which names their workshop and says the participant list comes next (S-04). A caregiver without a workshop sees "Nie masz przypisanej pracowni. Skontaktuj się z administratorem." The admin lands on `/dashboard` as today.
- Archiving a workshop clears it from the caregivers assigned to it. Changing an assigned workshop to a specialist room, or deleting it, is refused with a Polish message.
- The service-role key reaches the app only through `src/lib/supabase-admin.ts`, and lint fails if anything other than the accounts service imports it.
- CI runs the whole path: the admin creates a caregiver, the email is read from Mailpit, the caregiver signs in and lands on `/workshop`. Production deploys refuse to go out without the Resend and service-role secrets.

Verify: the CI checks below, plus one manual production run that creates an account to a real inbox.

### Key Discoveries:

- `create-admin.mjs:49-72`: create → change profile → on failure `auth.admin.deleteUser`. Account creation reuses this order, with sending the email as one more step that can fail.
- `handle_new_user()` inserts `(id)` only. The new name columns therefore have to be nullable at the database level. Users created by smoke and `create-admin` have no names, and the trigger runs before the app can fill the row in.
- The admin and caregivers share the `authenticated` role, so column grants can't tell them apart (the reason S-01 split out `participant_deadlines`). Here a column grant plus an admin-only RLS policy is enough, because nothing on `profiles` is hidden from its owner. The point is only that `role` and `email` stay unwritable.
- `ROOM_ERRORS["23503"]` (`src/lib/services/rooms.ts:11`) says the room is assigned to participants. Once `profiles` references rooms, the same SQLSTATE can mean caregivers too, so the message must become neutral.
- CI writes `.env` → `.dev.vars` for `npm run preview` (`.github/workflows/ci.yml:45-49`) and keeps the service-role key out of it on purpose. The preview server now needs that key, so this comment and step change.
- The deploy job builds the Worker's secrets as a JSON file (`ci.yml:166`), and its configuration check (`ci.yml:121-140`) names missing values. Both get the new secrets.

## What We're NOT Doing

- Password reset or resending the account email (S-09). A typo'd address that Resend accepts but that later bounces is fixed with S-09's reset.
- Invite links, a set-password page, or caregivers changing their own password. The emailed password is the PRD's choice.
- Changing a caregiver's email address, deleting accounts, or deactivating them (the PRD judged deactivation redundant).
- The workshop participant list, counts or attendance on `/workshop` (S-04).
- Reminder or calendar email (S-07/S-08). They reuse `src/lib/email.ts`, but nothing is scheduled here.
- Showing the password to the admin, or keeping it anywhere.
- Assigning a workshop to the admin account, or more than one workshop per caregiver.
- Playwright or other browser tests.
- Keeping `profiles.email` in sync with later auth email changes. No email change path exists.

## Implementation Approach

Bottom-up, in five phases. The database gets the staff fields and their rules first, and that migration is safe to apply before the code ships: it only adds columns, policies and triggers, and replaces `handle_new_user()` with a superset. The server plumbing comes next: env schema, the guarded service-role client, email transports and the accounts service. Then the admin screens and API, then the caregiver landing and redirect, and finally CI, deploy and docs.

The service-role client is used for exactly two calls, `auth.admin.createUser` and `auth.admin.deleteUser` (rollback). Everything else, including filling in the new profile, goes through the admin's own RLS-bound client, so the database rules still apply. Email goes through a small transport interface: `resend` (the default, and the only one production allows) or `mailpit` (local dev and CI, loopback URLs only).

## Critical Implementation Details

**Create sequence and rollback.** The order is: (1) `auth.admin.createUser({ email, password, email_confirm: true })`, where `email_exists` maps to "Konto z tym adresem e-mail już istnieje." and nothing is rolled back; (2) the admin's client updates the new profile with names and workshop; (3) the email is sent. If step 2 or 3 fails, `auth.admin.deleteUser` runs. If that delete also fails, log `account_rollback_failed` with the user id and show a message that tells the manager an incomplete account may exist. The email is sent last on purpose, because a sent email can't be recalled.

**Archive clears assignments.** Clearing happens in an `after update of archived_at` trigger on `rooms`, separate from the existing `before` check. That keeps the participant rule (block) and the caregiver rule (clear) independent. The profile check trigger must accept `workshop_room_id` becoming `null`.

**Never log emails or passwords** (AGENTS.md). Email failures log `account_email_failed` with the transport name and HTTP status only. The generated password exists only in memory and in the email body.

## Phase 1: Database — staff fields on profiles

### Overview

Add name, email and workshop to `profiles`, let the admin edit those columns only, and keep workshop assignments consistent with rooms.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/<YYYYMMDDHHmmss>_add_caregiver_profile_fields.sql`

**Intent**: Add the staff fields and their rules without breaking the running code.

**Contract**:

- `profiles` gains `first_name text`, `last_name text` (nullable, same trim/1–80 checks as participants when present), `email text` and `workshop_room_id uuid references public.rooms (id) on delete restrict`. Add an index on `workshop_room_id`.
- `handle_new_user()` is replaced (`create or replace`) so that it also copies `new.email` into `profiles.email`. Existing rows are backfilled from `auth.users`.
- Trigger `check_profile_workshop()` (security definer, before insert/update of `workshop_room_id`): a non-null value must be an existing, active room of kind `workshop`. Otherwise raise `profile_room_not_workshop` / `profile_room_archived` (`check_violation`).
- `check_room_in_use()` is extended: changing the kind of a room that is some profile's workshop raises `room_kind_assigned`. Archiving it is not blocked here.
- New `after update of archived_at` trigger on `rooms`: when a room becomes archived, set `workshop_room_id = null` on profiles that point to it.
- Policy `profiles_update_admin` (for update to authenticated, using/with check `(select public.is_admin())`). Grants: keep `select`, and add `grant update (first_name, last_name, workshop_room_id)`. No insert, delete or truncate. `role` and `email` stay unwritable through the API.
- Header comment updated to describe the new columns and who writes what.

#### 2. pgTAP tests

**File**: `supabase/tests/database/profiles_rls.test.sql` (extend)

**Intent**: Lock in the new rules.

**Contract**: Assert that:

- the admin can update a caregiver's names and workshop;
- a caregiver can't update their own or anyone's profile (0 rows, or 42501 for an ungranted column);
- nobody can update `role` or `email` through `authenticated` (42501);
- a specialist room or an archived workshop is rejected with the right message key;
- archiving a workshop nulls the assigned caregivers' `workshop_room_id`;
- re-kinding an assigned workshop raises `room_kind_assigned`;
- deleting an assigned workshop fails with 23503;
- a new auth user's profile gets their email;
- `truncate` still fails (42501).

### Success Criteria:

#### Automated Verification:

- Migration applies cleanly on a fresh stack: `npx supabase db reset`
- Database tests pass: `npx supabase test db`
- Existing smoke still passes against the unchanged app: `npm run smoke`

#### Manual Verification:

- In Studio, existing profiles show their email backfilled and `role` unchanged

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual check before Phase 2.

---

## Phase 2: Server plumbing — secrets, service-role client, email, accounts service

### Overview

Give the server a narrowly scoped service-role client, an email sender with two transports, and the accounts service that ties them together.

### Changes Required:

#### 1. Env schema and config status

**File**: `astro.config.mjs`, `src/lib/config-status.ts`, `.env.example`

**Intent**: Declare the new server-only secrets and show a banner when email isn't configured.

**Contract**:

- New `astro:env` server secrets, all optional: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `SDS <no-reply@example.org>`), `EMAIL_TRANSPORT` (`"resend" | "mailpit"`, default `resend`) and `MAILPIT_URL`.
- `configStatuses` gains an "E-mail" entry. It is configured when the service-role key and `EMAIL_FROM` are set and either the Resend key (resend transport) or `MAILPIT_URL` (mailpit transport) is.
- `.env.example` documents the local values: Mailpit URL, local secret key, and a sender such as `SDS <no-reply@sds.local>`.

#### 2. Service-role client

**File**: `src/lib/supabase-admin.ts` (new)

**Intent**: The single place the RLS-bypassing client is created.

**Contract**: `createAdminClient(): SupabaseClient | null`, with no session persistence or token refresh, and `null` when the URL or key is missing. The top-of-file comment says it is used only for `auth.admin.createUser` and `deleteUser` in `src/lib/services/accounts.ts`.

#### 3. Import guard

**File**: `eslint.config.js`

**Intent**: Make the module boundary enforceable.

**Contract**: A `no-restricted-imports` rule bans `@/lib/supabase-admin` everywhere, with an override block that allows it in `src/lib/services/accounts.ts` only.

#### 4. Email module

**File**: `src/lib/email.ts` (new)

**Intent**: One `sendEmail({ to, subject, text })` that S-07/S-08 can reuse.

**Contract**: Returns `ServiceResult`.

- `resend` transport: `POST https://api.resend.com/emails` with a Bearer key and JSON `{ from, to: [to], subject, text }`.
- `mailpit` transport: `POST ${MAILPIT_URL}/api/v1/send`, Mailpit's JSON shape. It refuses any `MAILPIT_URL` whose host isn't `127.0.0.1` or `localhost`, and reports that as unconfigured.
- Failures log `email_send_failed` with `{ transport, status }`, never the address. Missing configuration logs `email_not_configured`.

#### 5. Password generator

**File**: `src/lib/password.ts` (new)

**Intent**: A strong password a caregiver can type on a tablet.

**Contract**: `generatePassword(): string` returns 16 characters in groups of four (`xxxx-xxxx-xxxx-xxxx`). The characters come from a 31-symbol alphabet with no `0/O/1/l/I`, drawn with `crypto.getRandomValues` and rejection sampling (about 79 bits).

#### 6. Schema, types and accounts service

**Files**: `src/lib/schemas/accounts.ts`, `src/types.ts`, `src/lib/services/accounts.ts` (new)

**Intent**: Validate input and create, list, get and update caregiver accounts.

**Contract**:

- `accountSchema`: `firstName`, `lastName` (trim, 1–80), `email` (trim, lowercase, `z.email`) and `workshopRoomId` (uuid, required, message "Wybierz pracownię"). `accountUpdateSchema` is the same without `email`.
- Type `CaregiverAccount { id, firstName, lastName, email, workshopRoomId, workshopName }`.
- `listCaregivers(supabase)` returns caregivers sorted by last then first name (`Intl.Collator("pl")`), with the workshop name embedded.
- `getCaregiver(supabase, id)`.
- `updateCaregiver(supabase, id, input)`, which maps `profile_room_not_workshop` and `profile_room_archived` to Polish.
- `createCaregiver({ supabase, input, signInUrl })` follows the sequence and rollback in "Critical Implementation Details". The email is Polish plain text: subject "Twoje konto w SDS", body with the sign-in URL, the email address, the password, and a line saying to ask the administrator if it's lost.

#### 7. AGENTS.md rule

**File**: `AGENTS.md`

**Intent**: Replace the "Node scripts only" line with the new boundary.

**Contract**: The rule now says `SUPABASE_SERVICE_ROLE_KEY` may reach the app only through `src/lib/supabase-admin.ts`, used by `src/lib/services/accounts.ts` for creating and deleting auth users, with lint enforcing it. Never import it elsewhere or use it for data queries. `.dev.vars` may now carry the local stack's secret key. Also add `EMAIL_TRANSPORT=mailpit` to the local-dev notes.

### Success Criteria:

#### Automated Verification:

- Lint passes, and a temporary import of `@/lib/supabase-admin` from `src/pages/` makes lint fail: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`

#### Manual Verification:

- With the local stack running and `EMAIL_TRANSPORT=mailpit`, calling `sendEmail` from a temporary page puts a message in Mailpit (`http://127.0.0.1:54324`)

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual check before Phase 3.

---

## Phase 3: Admin accounts UI and API

### Overview

The admin screens and routes for listing, creating and editing caregivers.

### Changes Required:

#### 1. API routes

**Files**: `src/pages/api/admin/accounts/index.ts` (POST create), `src/pages/api/admin/accounts/[id].ts` (POST update)

**Intent**: Follow the rooms and participants route pattern.

**Contract**:

- Both routes read form data, validate with zod, set a flash with the typed values on failure (never the password) and redirect.
- Create calls `createCaregiver` with `signInUrl = new URL("/auth/signin", context.url.origin)`. On success it redirects to `/admin/accounts` with the notice "Utworzono konto dla Imię Nazwisko. Hasło wysłano na podany adres e-mail." On failure it goes back to `/admin/accounts/new`.
- Update uses `idSchema` and gets 404 for a malformed id.

#### 2. Pages and form

**Files**: `src/pages/admin/accounts/index.astro`, `new.astro`, `[id].astro`, `src/components/admin/AccountForm.tsx`

**Intent**: The manager sees her caregivers and can add or edit them.

**Contract**:

- The list shows name, email and workshop. Caregivers without a workshop get a visible "Brak pracowni" marker and are sorted first, so they get reassigned. There is an empty state and a "Dodaj konto" button.
- `AccountForm` mirrors `ParticipantForm`/`RoomForm`: `FormField` and `SelectField`, `SubmitButton` with `useSubmitting` against double submits, and `ServerError`. The workshop select lists active workshops only. Email is shown read-only on edit.

#### 3. Navigation and admin home

**Files**: `src/pages/admin/index.astro`, `src/components/AppShell.astro`, `src/pages/dashboard.astro`

**Intent**: Make accounts reachable.

**Contract**: The admin home gets a third "Konta" card (caregiver count, note "Pracownicy i ich pracownie"). The admin nav gets "Konta" → `/admin/accounts`. The dashboard admin card note becomes "Pokoje, uczestnicy i konta".

#### 4. Room error messages

**File**: `src/lib/services/rooms.ts`

**Intent**: Room errors stay true now that caregivers reference rooms.

**Contract**: `ROOM_ERRORS["23503"]` → "Nie można usunąć — pokój jest w użyciu. Zarchiwizuj go zamiast tego." Add `room_kind_assigned` → "Ta pracownia jest przypisana pracownikom. Najpierw zmień ich pracownię."

### Success Criteria:

#### Automated Verification:

- Lint, type check and build pass: `npm run lint`, `npx astro check`, `npm run build`
- Database tests still pass: `npx supabase test db`

#### Manual Verification:

- Locally, creating a caregiver puts the Polish email in Mailpit with a working password, and the list shows the new account
- An email that already exists shows "Konto z tym adresem e-mail już istnieje." and the form keeps what was typed
- With `MAILPIT_URL` pointed at a dead port, create shows the failure message and no new user appears in Studio (rollback)
- Editing name and workshop saves. Archiving that workshop then shows the caregiver as "Brak pracowni".
- The forms work at phone width and can't be submitted twice

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual checks before Phase 4.

---

## Phase 4: Caregiver landing

### Overview

Caregivers go straight to their workshop after signing in.

### Changes Required:

#### 1. Role-based landing

**Files**: `src/pages/api/auth/signin.ts`, `src/pages/index.ts`

**Intent**: Decide the landing page in one place.

**Contract**: After a successful sign-in, redirect to `/`. On `/`, a signed-out user goes to `/auth/signin`, a caregiver to `/workshop`, and the admin, or anyone whose role couldn't be read, to `/dashboard` (the middleware already handles a missing role).

#### 2. Workshop page

**Files**: `src/pages/workshop.astro` (new), `src/middleware.ts`

**Intent**: The page S-04 will fill in.

**Contract**:

- `/workshop` is added to `PROTECTED_ROUTES`, and the admin is redirected from it to `/dashboard`.
- The page reads the caregiver's own profile `workshop_room_id` and the room name through the cookie client. It shows the workshop name and the note "Lista uczestników pojawi się wkrótce". When there is no workshop, it shows the message "Nie masz przypisanej pracowni. Skontaktuj się z administratorem."
- A lookup error logs `workshop_lookup_failed` and shows a generic error.
- The caregiver nav gets "Pracownia" → `/workshop`.

### Success Criteria:

#### Automated Verification:

- Lint, type check and build pass: `npm run lint`, `npx astro check`, `npm run build`
- Existing smoke passes, including the caregiver dashboard steps: `npm run smoke`

#### Manual Verification:

- A caregiver created in Phase 3 signs in on a phone-width browser and lands on `/workshop` showing their workshop
- After their workshop is archived, the same caregiver sees the unassigned message
- The admin still lands on `/dashboard`, and visiting `/workshop` as admin redirects there

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual checks before Phase 5.

---

## Phase 5: CI, deploy, smoke and docs

### Overview

Prove the whole path in CI, ship the new secrets to production safely, and document the setup.

### Changes Required:

#### 1. Smoke test

**File**: `scripts/smoke.mjs`

**Intent**: Cover create → email → sign-in → landing over HTTP.

**Contract**: A new `accountSteps(admin)` (not in read-only mode) that:

- checks `/admin/accounts` and `/admin/accounts/new` render;
- checks a missing workshop is rejected;
- creates a caregiver with a random `smoke-…@example.test` address in a room the smoke test created;
- polls Mailpit (`MAILPIT_URL`, default `http://127.0.0.1:54324`, via `/api/v1/search?query=to:"…"` and then the message) and extracts the password;
- signs in as that caregiver, follows `/` to `/workshop`, and checks the workshop name appears;
- edits the name over POST;
- checks a caregiver gets 403 on `POST /api/admin/accounts`;
- registers the new user for the existing `finally` cleanup and deletes their Mailpit message.

The existing room cleanup has to run after the account is deleted, because of `on delete restrict`.

#### 2. CI workflow

**File**: `.github/workflows/ci.yml`

**Intent**: Run Mailpit in CI, give the preview server what it needs, and make sure production gets its secrets.

**Contract**:

- Smoke job: drop `mailpit` from `supabase start -x`. Write `SUPABASE_SERVICE_ROLE_KEY`, `EMAIL_TRANSPORT=mailpit`, `MAILPIT_URL=http://127.0.0.1:54324` and `EMAIL_FROM` into `.env`/`.dev.vars`, and update the comment.
- Deploy job: the configuration check also requires `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` and `EMAIL_FROM`. The secrets JSON includes those three and never `EMAIL_TRANSPORT` or `MAILPIT_URL`, so production always uses Resend.

#### 3. Docs and roadmap

**Files**: `README.md`, `AGENTS.md`, `context/foundation/roadmap.md`

**Intent**: Make setup repeatable and record the resolved unknown.

**Contract**:

- README: the "Production environment" table gains `SUPABASE_SERVICE_ROLE_KEY` (the hosted secret key), `RESEND_API_KEY` and `EMAIL_FROM`.
- README: a new "Email (Resend)" section covers creating a Resend account, adding and verifying the sending domain (SPF/DKIM DNS records), an API key with sending access only, and local Mailpit use.
- README: "Logs" gets the new events, and "Available scripts"/"Smoke test" mention the account steps.
- AGENTS.md: the Commands line on smoke prerequisites mentions Mailpit.
- Roadmap: S-02's email-service unknown is resolved as Resend with the user's domain.

### Success Criteria:

#### Automated Verification:

- Full local CI set passes: `npm run lint`, `npx astro check`, `npm run build`, `npx supabase test db`
- Smoke passes locally against `npm run preview` with Mailpit: `npm run smoke`
- The PR's `ci` and `smoke` jobs pass on GitHub

#### Manual Verification:

- Before merging: the Resend domain is verified, and `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` and `EMAIL_FROM` are added to the GitHub `production` environment
- After deploy: the manager (or the developer) creates a caregiver in production for a real inbox. The email arrives (not in spam), the password works, and the caregiver lands on `/workshop`.
- Cloudflare Worker logs show no `email_*` or `account_*` errors for that run

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual checks.

---

## Testing Strategy

### Database tests (pgTAP):

- Admin update of names and workshop; caregiver update denied; `role`/`email` unwritable; truncate denied
- Workshop rules: specialist rejected, archived rejected, archive clears, re-kind blocked, delete restricted
- Email copied from `auth.users` on insert

### Integration (smoke over HTTP):

- Admin creates caregiver → Mailpit receives the email → caregiver signs in with the emailed password → lands on `/workshop` with the workshop name
- Validation (missing workshop), caregiver forbidden on the accounts API, edit saves

### Manual Testing Steps:

1. Create a caregiver locally and read the email in Mailpit; sign in on a phone-width browser.
2. Use a duplicate email, then a dead `MAILPIT_URL` (rollback), and confirm the messages and that no orphan user exists.
3. Archive the caregiver's workshop and confirm the list marker and the caregiver's unassigned message.
4. After deploy, do one production creation to a real inbox and check spam placement.

## Migration Notes

- The migration only adds things. The deployed code reads only `profiles.role`, so applying it before the new Worker is safe. The `handle_new_user()` replacement only adds a column to its insert.
- Production prerequisites, done by hand before merging: verify the sending domain in Resend; add `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` and `EMAIL_FROM` to the `production` environment. The deploy check fails fast and names anything missing.
- Rollback: `wrangler rollback` restores the previous Worker. The new columns and triggers stay and are harmless to the old code.

## References

- Roadmap item: `context/foundation/roadmap.md` (S-02)
- PRD: `context/foundation/prd.md` FR-001, FR-003, FR-004, Access Control
- Rollback pattern: `scripts/create-admin.mjs:49-72`
- Admin CRUD pattern: `src/lib/services/rooms.ts`, `src/pages/api/admin/rooms/index.ts`, `src/components/admin/ParticipantForm.tsx`
- Room rules: `supabase/migrations/20261024120000_create_rooms_and_participants.sql:97-123`
- Prior decisions: `context/archive/2026-10-23-admin-only-access/plan.md`

## Deviations and Review Fixes

Recorded after implementation; the phase blocks above remain the plan as approved.

**Deviations during implementation**

- Phase 4, landing: sign-in does not redirect through `/`. Both sign-in and `/` call `landingPath(role)` (`src/lib/landing.ts`), so the rule lives in one place and sign-in saves one redirect. Sign-in reads the role after signing in; when that lookup fails, it falls back to `/dashboard`, and the middleware then handles the missing role.
- Phase 4, admin on `/workshop`: the redirect to `/dashboard` lives in `src/middleware.ts`, not the page, because a top-level `return` in Astro frontmatter crashed ESLint (`no-misused-promises`).
- Phase 3, room page: `src/pages/admin/rooms/[id].astro` warns that archiving a workshop unassigns its caregivers, and the delete text now covers caregivers. Neither was in the plan.
- Phase 5, smoke: throwaway addresses use `@example.com` like the rest of the script, not `@example.test`.
- Logging: when `fetch` throws (a network error or the send timeout), `email_send_failed` logs `{ transport, message }`; for an HTTP error it logs `{ transport, status }`. `account_email_failed` logs `{ userId }` only, because `email_send_failed` already carries the transport and status. No line contains an address or password.
- Phase 2, accounts service: an extra pre-check (`account_create_not_configured`) refuses to create anyone when the service-role key or email is missing.

**Fixes from the implementation review** (`reviews/impl-review.md`)

- F1: the email `fetch` gives up after 10 s (`AbortSignal.timeout`), so a hung provider is rolled back like any other send failure. The README explains how to remove a leftover account.
- F2: `createCaregiver` checks `is_admin()` through the caller's own session before touching the service-role client, and fails closed (`account_admin_check_failed`).
- F3: pgTAP checks that a caregiver can't choose their own workshop or change another caregiver's name (profiles 33 tests).
- F4: migration `20261024202429_lock_room_in_profile_workshop_check.sql` reads the room `for share` in `check_profile_workshop()`, so assigning and archiving the same workshop at the same time can't leave a caregiver on an archived workshop.
- F6: the `/workshop` lookup moved to `getOwnWorkshopName()` in `src/lib/services/accounts.ts`.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — staff fields on profiles

#### Automated

- [x] 1.1 Migration applies cleanly on a fresh stack — 32286bd
- [x] 1.2 Database tests pass — 32286bd
- [x] 1.3 Existing smoke still passes against the unchanged app — 32286bd

#### Manual

- [x] 1.4 Existing profiles show their email backfilled and role unchanged — 32286bd

### Phase 2: Server plumbing — secrets, service-role client, email, accounts service

#### Automated

- [x] 2.1 Lint passes and a stray supabase-admin import fails lint — e1cfb1a
- [x] 2.2 Type check passes — e1cfb1a
- [x] 2.3 Build passes — e1cfb1a

#### Manual

- [x] 2.4 sendEmail delivers to local Mailpit — e1cfb1a

### Phase 3: Admin accounts UI and API

#### Automated

- [x] 3.1 Lint, type check and build pass — 82cf159
- [x] 3.2 Database tests still pass — 82cf159

#### Manual

- [x] 3.3 Creating a caregiver emails a working password and lists the account — 82cf159
- [x] 3.4 Duplicate email is rejected and keeps the typed form — 82cf159
- [x] 3.5 Email failure rolls the account back — 82cf159
- [x] 3.6 Edit saves; archiving the workshop shows "Brak pracowni" — 82cf159
- [x] 3.7 Forms work at phone width and resist double submits — 82cf159

### Phase 4: Caregiver landing

#### Automated

- [x] 4.1 Lint, type check and build pass — 6144b42
- [x] 4.2 Existing smoke passes — 6144b42

#### Manual

- [x] 4.3 Caregiver lands on /workshop with their workshop on a phone-width browser — 6144b42
- [x] 4.4 Unassigned caregiver sees the unassigned message — 6144b42
- [x] 4.5 Admin still lands on /dashboard and is redirected from /workshop — 6144b42

### Phase 5: CI, deploy, smoke and docs

#### Automated

- [x] 5.1 Full local CI set passes — b20f71b
- [x] 5.2 Smoke passes locally with Mailpit — b20f71b
- [x] 5.3 PR ci and smoke jobs pass on GitHub — b20f71b

#### Manual

- [x] 5.4 Resend domain verified and production secrets added before merge — b20f71b
- [x] 5.5 Production account creation reaches a real inbox and the caregiver lands on /workshop — b20f71b
- [x] 5.6 Worker logs show no email or account errors — b20f71b
