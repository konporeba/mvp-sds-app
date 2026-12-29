# Rooms and Participant Roster Implementation Plan

## Overview

Give the manager (the single admin) Polish screens, in the facility's "mvp-sds" design, to manage the facility's **rooms** (workshops and specialists) and its **participants** (first and last name, an optional home workshop, the current decision and the next plan evaluation date). Records can be archived and restored, or deleted when they were entered by mistake. Caregivers can read active participants' names and the active rooms, never the dates.

This is roadmap item S-01 (`context/foundation/roadmap.md`), PRD FR-005 and FR-006. It is the app's first domain data: S-02 (workshop assignment), S-03 (schedule), S-04/S-05 (attendance and moves), S-07 (reminders) and S-10 (monthly totals) all read these tables. The same change also moves the whole app to Polish and to the design system from the `mvp-sds` canvas.

## Current State Analysis

- **Data:** the only table is `public.profiles` (`supabase/migrations/20261023200000_create_profiles_and_roles.sql`). It sets the access pattern: RLS on, admin-only policies call `(select public.is_admin())`, grants are narrowed with `revoke all` and granted back explicitly. `context/foundation/lessons.md` makes that a rule for every new table, along with a pgTAP assertion that TRUNCATE fails.
- **Admin area:** `/admin` (`src/pages/admin/index.astro`) is a placeholder. `src/middleware.ts:7-8` already guards `/admin` and `/api/admin` (non-admins are redirected, or get a 403 JSON response on `/api/`).
- **Forms:** the only form is sign-in, a React island (`src/components/auth/SignInForm.tsx`) with hand-written client checks. It does a native POST to `src/pages/api/auth/signin.ts`, which validates with zod and redirects with `?error=`. Shared form parts live in `src/components/auth/` (`FormField`, `SubmitButton`, `ServerError`).
- **Look:** `src/styles/global.css` has shadcn's neutral token layer (`:root` and `.dark`, mapped by `@theme inline`; `@custom-variant dark (&:is(.dark *))` at line 4) and a `bg-cosmic` utility. That utility is used by `signin.astro`, `dashboard.astro` and `admin/index.astro`. `src/components/Topbar.astro` is the navigation. Only `button` exists in `src/components/ui/`.
- **Language:** English everywhere except the config banner (`src/lib/config-status.ts`, `Layout.astro`'s "Uwaga"). User-facing English strings: sign-in page and form, `signin.ts` zod messages and the raw Supabase error message it forwards (`signin.ts:35`), `middleware.ts:11-12` (`NO_ACCESS`, `ACCESS_CHECK_FAILED`), dashboard, topbar. `Layout.astro` has `lang="en"` and the default title "10x Astro Starter".
- **Design source:** the canvas "ŚDS Mszana Górna — aplikacja" (https://claude.ai/artifact/EUmEa7EbPXX1XMqtAAVpPd). Board "Design system" (v4) defines the "Earthy Forest" palette, Plus Jakarta Sans (display) and Inter (text), frosted-glass cards on soft gradients, light and dark modes, radii 11/14/18/22/24, spacing 4–24, 44 px touch targets, 4.5:1 contrast, and status shown by colour + icon + word. Boards "Logowanie", "Panel administratora" and "Decyzje i przypomnienia" show sign-in, the desktop admin panel (sidebar "Menu", "ADMIN" badge with a crown) and decision cards.
- **Tests:** pgTAP in `supabase/tests/database/` (`profiles_rls.test.sql`, 13 tests). `scripts/smoke.mjs` asserts status codes and `Location` prefixes only, never text, so translation does not break it. Its signed-in steps create throwaway caregiver and admin users with the service-role key and delete them at the end.

## Desired End State

- The manager, signed in on desktop or phone, sees a Polish app in the mvp-sds design. The design follows the device's light or dark setting.
- **Rooms** (`/admin/rooms`): she can add a room with a name and a kind (workshop or specialist), rename it, change its kind, archive it, restore it, and delete it while nothing references it.
- **Participants** (`/admin/participants`): an active list and an archived list. She can add and edit a participant with first and last name and an optional home workshop. A decision is optional; when given it has a kind (3 months / 1 year / 2 years), a start and an end date. A next plan evaluation due date is optional. She can archive, restore and delete.
- Caregivers can read active rooms and active participants (names and home workshop) through the database. They cannot read any decision or evaluation date, and cannot change anything. RLS enforces both rules, and pgTAP proves them.
- Bad input is rejected with a Polish message: a duplicate room name (any letter case), a decision ending on or before its start, a partially filled decision, a home "workshop" that is a specialist room, or archiving a workshop that is still home to active participants.
- Sign-in, the dashboard and the admin landing page are in Polish and in the new design, and keep their behaviour.

**Verify by:** `npx supabase test db` and the extended `npm run smoke` passing in CI. Then the manager (or the developer as admin) enters a few real rooms and participants on desktop and on a phone, in light and dark mode, and a caregiver account confirms it sees no dates.

### Key Discoveries:

- `src/middleware.ts:7-8,58-63`: `/admin/**` and `/api/admin/**` are already admin-only, so new routes need no guard changes.
- `src/styles/global.css:4-77`: shadcn's semantic tokens (`--background`, `--primary`, `--muted`, …) are the right place for the palette. Replacing their values re-skins `button` and any shadcn component added later. Switching the `dark` custom variant to `@media (prefers-color-scheme: dark)` makes `dark:` follow the device without JS.
- `src/pages/api/auth/signin.ts:29-36`: the pattern to follow is zod first, then Supabase, redirect with `?error=`, and `logError` only for non-expected failures.
- `scripts/smoke.mjs:75-81,143-146`: `createUser()` plus the service-role PATCH of `profiles.role` gives an admin session over HTTP. New steps can reuse it.
- Postgres column privileges cannot differ between admin and caregiver, because both are the `authenticated` role. Hiding dates from caregivers therefore needs a separate table with its own policies.

## What We're NOT Doing

- Decision history. Only the current decision is stored; renewing overwrites it, and the paper file stays the record of past decisions.
- Computing the next plan evaluation (no "last evaluation + 6 months"). The manager enters the due date directly.
- Suggesting a decision end date from its kind and start date. The fields are independent; only end > start is checked.
- CSV import or a seed script. The first roster is typed in through the forms.
- Caregiver-facing participant lists, locations or counts (S-04, S-05). Schedules (S-03). Reminders, countdowns or "days left" (S-07). Workshop assignment of caregivers (S-02).
- A light/dark toggle, an i18n framework or an English version. Polish strings are written directly.
- A retention or erasure policy for archived participants (delete covers erasure on request for now).
- Search or pagination (about 32 participants and 8 rooms).
- Restyling anything beyond the existing pages (sign-in, dashboard, admin landing) and the new admin pages.

## Implementation Approach

1. **Data first.** One migration with three tables, triggers and policies, proven with pgTAP before any UI exists. It only adds objects, so it is compatible with the currently deployed code (expand-only, per AGENTS.md).
2. **Shell second.** Apply the design system and Polish to the existing screens, so the new admin pages are built once, directly in the final look and language. Behaviour stays the same, and the existing smoke test proves it.
3. **Rooms, then participants.** Participants need rooms (home workshop), so rooms land first and establish the admin CRUD pattern (shared zod schema, service module, API routes, Astro page with a React form island, smoke steps). Participants reuse it.

## Critical Implementation Details

**Saving a participant is one transaction.** A participant row and its `participant_deadlines` row must be written together. Two PostgREST calls could leave a participant without its dates if the second fails. The API therefore calls one `security invoker` function, `public.save_participant(...)`, so RLS still applies, and it upserts both rows in a single transaction.

**Integrity lives in the database, not only the form.** The admin can reach PostgREST directly with her session, so the rules that keep later slices sound are triggers and constraints. These cover the home room being a workshop, never archiving or re-kinding a workshop that is still someone's home, end after start, and all-or-none decision fields. The API maps their errors to Polish messages by SQLSTATE and a stable message key, and the zod schema repeats the simple ones so most mistakes never reach the server.

**Dates are calendar dates, not instants.** Columns are `date`, values travel as `YYYY-MM-DD` strings from `<input type="date">`, and are displayed with `Intl.DateTimeFormat("pl-PL", { timeZone: "UTC" })` on a UTC-midnight date. Never pass them through `new Date(local)` arithmetic, which shifts a day across time zones.

## Phase 1: Data Model and Access Rules

### Overview

Create the rooms, participants and deadlines tables with their rules and access policies, and prove them with pgTAP. No app code changes.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/<timestamp>_create_rooms_and_participants.sql`

**Intent**: Store the roster with the integrity rules later slices rely on, readable by caregivers only where the PRD allows.

**Contract**:

- Enums: `public.room_kind` (`workshop`, `specialist`); `public.decision_kind` (`three_months`, `one_year`, `two_years`).
- `public.rooms`: `id uuid pk default gen_random_uuid()`, `name text not null` (trimmed, 1–80 chars), `kind room_kind not null`, `archived_at timestamptz` (null = active), `created_at timestamptz not null default now()`. Unique index on `lower(name)` across active and archived rooms (an archived room is restored, not re-created).
- `public.participants`: `id uuid pk`, `first_name text not null`, `last_name text not null` (each trimmed, 1–80 chars), `home_room_id uuid references rooms(id) on delete restrict` (nullable), `archived_at timestamptz`, `created_at`. No other personal columns (AGENTS.md hard rule).
- `public.participant_deadlines`: `participant_id uuid pk references participants(id) on delete cascade`, `decision_kind decision_kind`, `decision_start date`, `decision_end date`, `plan_evaluation_due date`. Checks: the three decision columns are all null or all set; `decision_end > decision_start`.
- Triggers (raise `check_violation` with a stable message key the API maps):
  - On `participants` insert/update: a non-null `home_room_id` must point at a room of kind `workshop` (`home_room_not_workshop`).
  - On `rooms` update: a room that is the home of an **active** participant cannot become `specialist` (`room_kind_in_use`) or be archived (`room_archive_in_use`).
- `public.save_participant(p_id uuid, p_first_name text, p_last_name text, p_home_room_id uuid, p_decision_kind decision_kind, p_decision_start date, p_decision_end date, p_plan_evaluation_due date) returns uuid`: `security invoker`, `set search_path = ''`. Inserts when `p_id` is null, else updates. Upserts the deadlines row in the same transaction, and returns the participant id. Execute revoked from `public`/`anon`, granted to `authenticated`.
- RLS on all three tables, per operation and role:
  - `rooms`, `participants`: select for `authenticated` when `archived_at is null` or `(select public.is_admin())`. Insert, update and delete only when `(select public.is_admin())`.
  - `participant_deadlines`: select, insert, update and delete only when `(select public.is_admin())`. Caregivers get zero rows.
- Grants (lessons.md): `revoke all` on each table from `anon, authenticated`, then grant `select, insert, update, delete` to `authenticated` only. No TRUNCATE, nothing for `anon`.
- Table comments state who may read what (mirroring `profiles`).

#### 2. Database tests

**File**: `supabase/tests/database/roster_rls.test.sql` (new)

**Intent**: Prove the access rules and integrity rules, so later slices can trust them.

**Contract**: Same structure as `profiles_rls.test.sql` (transaction, demote any local admin, fixture users, `set local role authenticated` with JWT claims). It asserts:

- RLS is enabled on all three tables.
- Caregiver: sees active rooms and participants only, sees zero deadlines rows even when they exist, and every insert, update and delete on each table affects nothing or is rejected. TRUNCATE on each table fails with 42501.
- `anon`: select on each table fails with 42501.
- Admin: inserts, updates, archives and restores rooms and participants, sees archived rows, and reads and writes deadlines. `save_participant` creates and then updates a participant together with its deadlines.
- Integrity:
  - A duplicate room name in another letter case is rejected (23505).
  - A specialist room as home is rejected.
  - Archiving or re-kinding a workshop that is home to an active participant is rejected, but allowed when only archived participants live there.
  - Deleting a room referenced by a participant is rejected (23503).
  - A decision with end ≤ start, or only partly filled, is rejected (23514).
  - `save_participant` with invalid deadlines leaves no participant row behind.
  - Deleting a participant removes its deadlines row.

#### 3. Agent rules

**File**: `AGENTS.md`

**Intent**: Keep the data-minimisation rule accurate now that a participant has a home workshop, and keep "delete only for mistakes" safe for future tables.

**Contract**:

- The **Participant data** hard rule gains: "plus an optional home workshop; decision and plan dates live in `participant_deadlines`, readable by the admin only".
- The **Migrations** rule gains: "tables that reference `participants` or `rooms` use `on delete restrict`, so deleting a record that is in use fails instead of erasing history".

### Success Criteria:

#### Automated Verification:

- Migration applies on a fresh local database: `npx supabase db reset`
- Database tests pass, including the new file: `npx supabase test db`
- Linting passes: `npm run lint`
- Formatting passes for changed docs: `npx prettier --check AGENTS.md`

#### Manual Verification:

- In local Studio, the three tables show RLS enabled, and `authenticated` has no TRUNCATE grant (Table privileges view)
- Review of the migration against lessons.md: every table revokes all, then grants only what its policies cover

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Design System and Polish App Shell

### Overview

Apply the mvp-sds design system app-wide (tokens, fonts, light/dark, layout and navigation) and translate every existing user-facing string to Polish, without changing behaviour.

### Changes Required:

#### 1. Design tokens and fonts

**Files**: `src/styles/global.css`, `package.json`

**Intent**: Make the canvas's design system the app's single source of colours, type, radii and surfaces, in both modes.

**Contract**:

- The `dark` custom variant becomes `@media (prefers-color-scheme: dark)`. The `.dark` token block moves into that media query on `:root`.
- shadcn semantic tokens take Earthy Forest values. Light: page `#F2F0EA` plus three soft radial gradients, text `#1C2A23`, secondary text `#56635B`, accent gradient `#6A9468 → #3A5A40 → #2F473A`, on-accent `#FFFFFF`. Dark ("ciemna sosna"): page `#0C120F` plus gradients, text `#EEF0E8`, secondary `#A3AEA4`, accent gradient `#D6E0C2 → #A3B18A → #7FA27D`, on-accent `#12201A`.
- Status tokens: info, warning and danger in soft and strong variants (light `#1C5799` / `#7A4F00` / `#A3221B`, dark `#9CC4F4` / `#F2CB79` / `#F4A39B`). These are used for errors and notices now and statuses later. Exact values come from the canvas's `Decyzje.dc.html` light and dark token sets and the "Design system" board.
- Utilities replacing `bg-cosmic`: `bg-app` (page background with gradients) and `glass` (fill white 58–60% / dark 6%, blur 18–24 px with saturate 140%, 1 px border white 85% / 11%, soft green shadow). Radii scale 11/14/18/22/24.
- Fonts self-hosted via npm `@fontsource-variable/inter` and `@fontsource/plus-jakarta-sans` (600, 700), imported once in the layout. `--font-sans` is Inter, `--font-display` is Plus Jakarta Sans.
- `bg-cosmic` is removed once no page uses it.

#### 2. Layout and navigation

**Files**: `src/layouts/Layout.astro`, `src/components/AppShell.astro` (new, replaces `src/components/Topbar.astro`)

**Intent**: One shell for signed-in pages, matching the canvas: a sidebar on desktop, a bottom navigation bar on phones and tablets, and the admin badge.

**Contract**:

- `Layout.astro`: `lang="pl"`, default title "ŚDS Mszana Górna", `theme-color` meta for both modes, body uses `bg-app` and the text font.
- `AppShell.astro` props: `title` (page heading) and a default slot. It shows the user's email and role (`Administrator` / `Pracownik`), plus the "ADMIN" badge with a crown icon for the admin.
- Navigation items only for pages that exist: "Pulpit" (`/dashboard`). For the admin also "Pokoje" (`/admin/rooms`) and "Uczestnicy" (`/admin/participants`). Then "Wyloguj" (a POST form to `/api/auth/signout`).
- The active item is marked with `aria-current="page"`. Targets are at least 44 px. Below `lg`, the items sit in a bottom bar. At `lg` and above, they sit in a left sidebar.
- `dashboard.astro` and `admin/index.astro` use `AppShell`. `Topbar.astro` is deleted.

#### 3. Polish text and the restyled existing pages

**Files**: `src/pages/auth/signin.astro`, `src/components/auth/*.tsx`, `src/pages/api/auth/signin.ts`, `src/middleware.ts`, `src/pages/dashboard.astro`, `src/pages/admin/index.astro`

**Intent**: Every string a user can see is Polish, and the existing pages look like the canvas's boards.

**Contract**:

- **Sign-in** (canvas board "Logowanie"):
  - Labels: "E-mail", "Hasło". Button "Zaloguj się", pending text "Logowanie…".
  - Client and zod messages in Polish ("Podaj adres e-mail", "Podaj prawidłowy adres e-mail", "Podaj hasło").
  - The password toggle gets a Polish `aria-label`.
- `signin.ts` no longer forwards Supabase's English message. `invalid_credentials` becomes "Nieprawidłowy e-mail lub hasło.", and anything else becomes "Nie udało się zalogować. Spróbuj ponownie." The `logError` rule is unchanged. "Supabase is not configured" becomes "Logowanie jest chwilowo niedostępne."
- `middleware.ts` messages: `NO_ACCESS` becomes "Twoje konto nie ma dostępu. Skontaktuj się z administratorem.", and `ACCESS_CHECK_FAILED` becomes "Nie udało się sprawdzić uprawnień. Spróbuj ponownie."
- **Dashboard ("Pulpit"):** a greeting with the email and role, in a glass card.
- **Admin landing ("Administracja"):** links to Pokoje and Uczestnicy, with the count of active rooms and participants (read with the admin's session).
- Shared form parts (`FormField`, `SubmitButton`, `ServerError`) move from `src/components/auth/` to `src/components/forms/`, restyled to the design system, because the admin forms reuse them.
- Accessibility: text contrast at least 4.5:1 in both modes, visible focus rings, real `<label>`s.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`
- Build succeeds: `npm run build`
- Full smoke passes unchanged against the local preview: `npm run build && npm run preview -- --port 4321`, then `npm run smoke`
- No English UI strings or `bg-cosmic` left in pages and components (user-visible text only, not identifiers like `PasswordToggle`): `grep -rnE "bg-cosmic|[\">][^\"<{]*\b(Sign in|Dashboard|Sign out|Password|Welcome)\b[^\"<]*[\"<]" src/pages src/components` returns nothing

#### Manual Verification:

- Sign-in, Pulpit and Administracja match the canvas look in light and dark mode (switch the OS or browser setting), on a phone width (390 px) and on desktop (1440 px)
- A wrong password shows "Nieprawidłowy e-mail lub hasło." and a caregiver opening `/admin` lands on Pulpit
- The bottom bar on a phone and the sidebar on desktop reach every item. Keyboard Tab order and focus rings are visible

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Rooms Administration

### Overview

The manager manages rooms at `/admin/rooms`. This phase sets the admin CRUD pattern that participants reuse.

### Changes Required:

#### 1. Shared schema, types and service

**Files**: `src/lib/schemas/rooms.ts` (new), `src/types.ts`, `src/lib/services/rooms.ts` (new)

**Intent**: One validation source for the browser and the server, and one place that talks to the `rooms` table and turns database errors into Polish messages.

**Contract**:

- `roomSchema` (zod): `name` (trimmed, 1–80, Polish messages) and `kind` (`workshop` | `specialist`). Used by the form island and the API.
- `src/types.ts`: `RoomKind`, `Room` (`id`, `name`, `kind`, `archivedAt`), mirroring the enum like `UserRole`.
- `rooms.ts` exports `listRooms(supabase)` (active and archived, sorted by name with Polish collation via `Intl.Collator("pl")`), `getRoom`, `createRoom`, `updateRoom`, `archiveRoom`, `restoreRoom` and `deleteRoom`.
- Each returns `{ ok: true, … } | { ok: false, message }`. 23505 maps to "Pokój o tej nazwie już istnieje.", 23503 to "Nie można usunąć — pokój jest przypisany uczestnikom. Zarchiwizuj go zamiast tego.", `room_archive_in_use` to "Najpierw zmień pracownię domową aktywnych uczestników.", and `room_kind_in_use` to a similar message.
- Unexpected errors call `logError("room_save_failed", { code, message })` and return "Nie udało się zapisać. Spróbuj ponownie."

#### 2. API routes

**Files**: `src/pages/api/admin/rooms/index.ts`, `src/pages/api/admin/rooms/[id].ts`, `src/pages/api/admin/rooms/[id]/archive.ts`, `.../[id]/restore.ts`, `.../[id]/delete.ts`

**Intent**: Plain form POST endpoints (no JS required) that validate, call the service and redirect back.

**Contract**:

- Each exports uppercase `POST` and parses `formData` with `roomSchema` where a body is expected.
- Each redirects to `/admin/rooms?notice=<Polish success text>` or `?error=<message>`, and the edit route redirects to `/admin/rooms/<id>?error=…` on failure.
- An invalid `id` (not a uuid) gets a 404 response.
- No guard code: the middleware already returns 403 for non-admins.

#### 3. Pages and form

**Files**: `src/pages/admin/rooms/index.astro`, `src/pages/admin/rooms/[id].astro`, `src/components/admin/RoomForm.tsx` (new)

**Intent**: A list with an add form, and an edit page, in the design system.

**Contract**:

- **List page:**
  - "Pracownie" and "Specjaliści" groups of active rooms (kind shown by icon and word), each linking to its edit page, plus a collapsed "Zarchiwizowane" group with "Przywróć" buttons.
  - An add form at the top. The `notice` and `error` query params are shown as a status or alert message.
- **Edit page:**
  - A `RoomForm` with name and kind, plus "Zarchiwizuj" and "Usuń" as separate POST forms.
  - "Usuń" asks for confirmation (a native `confirm()` in the island, or a second step), and its copy explains that delete is for mistakes.
- `RoomForm` is a React island using `roomSchema.safeParse` for client errors, then a native POST, following `SignInForm`.

#### 4. Smoke steps

**File**: `scripts/smoke.mjs`

**Intent**: Prove the admin flow and the guard over HTTP.

**Contract**:

- In the signed-in steps, the admin creates a room (302 to `/admin/rooms?notice=`), a duplicate name in another case is rejected (302 with `?error=`), and the room is renamed, archived, restored and deleted (302 each). `/admin/rooms` returns 200 for the admin.
- A caregiver POST to `/api/admin/rooms` returns 403. An anonymous `/admin/rooms` redirects to sign-in.
- Rooms created by the run are deleted in the `finally` cleanup with the service-role key. Read-only mode is unchanged.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`
- Build succeeds: `npm run build`
- Database tests still pass: `npx supabase test db`
- Full smoke, including the new room steps, passes against the local preview: `npm run smoke`
- Read-only smoke still passes: `SMOKE_MODE=read-only npm run smoke`

#### Manual Verification:

- As admin on desktop and on a phone: add "Plastyczna" (workshop) and "Psycholog" (specialist), rename one, archive and restore it, delete it. Each step shows a Polish confirmation
- Adding "plastyczna" when "Plastyczna" exists shows the duplicate message without losing the typed name (client check or server message)
- The page reads well in light and dark mode

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: Participants Administration

### Overview

The manager manages participants at `/admin/participants`, with home workshop, decision and plan evaluation, using the pattern from Phase 3.

### Changes Required:

#### 1. Shared schema, types and service

**Files**: `src/lib/schemas/participants.ts` (new), `src/types.ts`, `src/lib/services/participants.ts` (new)

**Intent**: Validate the participant form identically in the browser and on the server, and save it atomically.

**Contract**:

- `participantSchema` (zod):
  - `firstName` and `lastName` (trimmed, 1–80).
  - `homeRoomId` (uuid, or empty for none).
  - `decisionKind`, `decisionStart`, `decisionEnd` (all empty, or all set, with end after start; dates as `YYYY-MM-DD`).
  - `planEvaluationDue` (optional date).
  - Polish messages per field. Past dates are allowed.
- `src/types.ts`: `DecisionKind` and `Participant` (with optional `deadlines`). Polish labels: "3 miesiące", "1 rok", "2 lata".
- `participants.ts` exports:
  - `listParticipants(supabase, { archived })`: sorted by last name, then first name, with `Intl.Collator("pl")`, joined with the home room name and, for the admin, deadlines.
  - `getParticipant` and `saveParticipant`. `saveParticipant` calls `rpc("save_participant", …)`.
  - `archiveParticipant`, `restoreParticipant` and `deleteParticipant`.
  - Trigger keys and check violations map to Polish messages (e.g. `home_room_not_workshop` becomes "Pracownia domowa musi być pracownią, nie specjalistą."). Unexpected errors log `participant_save_failed`.

#### 2. API routes

**Files**: `src/pages/api/admin/participants/index.ts`, `.../[id].ts`, `.../[id]/archive.ts`, `.../[id]/restore.ts`, `.../[id]/delete.ts`

**Intent and contract**: As for rooms. Redirects go to `/admin/participants?notice=…`, or back to the form page with `?error=` on failure.

#### 3. Pages and form

**Files**: `src/pages/admin/participants/index.astro`, `src/pages/admin/participants/new.astro`, `src/pages/admin/participants/[id].astro`, `src/components/admin/ParticipantForm.tsx` (new)

**Intent**: A readable roster and a form that makes the decision fields easy to fill or leave empty.

**Contract**:

- **List:**
  - "Aktywni" and "Zarchiwizowani" tabs (query param).
  - Each row shows initials, full name, home workshop, decision end with kind ("Decyzja 1 rok do 20.11.2026"), and the next plan evaluation date. A missing decision shows "brak decyzji" as a neutral, non-alarming label.
  - Desktop shows a table, phones show cards. No countdowns (S-07).
- **Form:**
  - Name fields.
  - A home workshop `<select>` listing active workshops only, plus "— brak —".
  - A "Decyzja" fieldset with kind, start and end, and a "Ocena planu" field with the due date (`<input type="date">`).
  - Archive and delete actions on the edit page, as for rooms.
- `ParticipantForm` validates with `participantSchema.safeParse` before the native POST, keeping typed values on client-side errors.

#### 4. Smoke steps

**File**: `scripts/smoke.mjs`

**Intent**: Prove the participant flow and that caregivers cannot read dates.

**Contract**:

- The admin creates a workshop and a participant with a decision and an evaluation date (302 with `notice`). A decision with end before start is rejected (302 with `?error=`). Edit, archive, restore and delete each return 302.
- A caregiver's direct `GET /rest/v1/participant_deadlines` (with the caregiver's access token and the anon key) returns `[]`, while `GET /rest/v1/participants` returns the active participant.
- A caregiver POST to `/api/admin/participants` returns 403.
- Cleanup deletes created participants and rooms with the service-role key.

### Success Criteria:

#### Automated Verification:

- Linting passes: `npm run lint`
- Type checking passes: `npx astro check`
- Build succeeds: `npm run build`
- Database tests still pass: `npx supabase test db`
- Full smoke, including the participant steps, passes against the local preview: `npm run smoke`
- Read-only smoke still passes: `SMOKE_MODE=read-only npm run smoke`

#### Manual Verification:

- As admin: add three participants (one with no decision, one with a 3-month decision and an evaluation date, two sharing a name), edit one, archive and restore one, delete one. Every step shows Polish feedback, and dates display as `dd.mm.rrrr` with no day shift
- The home workshop picker offers workshops only. Archiving "Plastyczna" while an active participant has it as home shows the "Najpierw zmień pracownię domową…" message
- Signed in as a caregiver, `/admin/participants` redirects to Pulpit
- Roster and form are usable on a phone in light and dark mode, and on desktop

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Addendum (implementation)

Added during implementation and after the implementation review (`reviews/impl-review.md`):

- **`home_room_archived` rule** (Phase 1): an active participant's home must be an active workshop. This complements `room_archive_in_use` on the participant side (create, edit, restore) and is covered by pgTAP.
- **Archived home stays selectable** (Phase 4): on an archived participant's edit page, the current home workshop is offered even if it has since been archived, labelled "(zarchiwizowana)".
- **Dashboard link** (Phase 2): the admin's Pulpit links to Administracja.
- **404 pages with a message** (Phases 3–4): `/admin/rooms/[id]` and `/admin/participants/[id]` set status 404 and render "Nie znaleziono …" instead of returning an empty response. A top-level `return` in Astro frontmatter crashes the `@typescript-eslint/no-misused-promises` rule.
- **Flash cookie instead of query parameters** (review F1): admin redirects go to bare paths. The outcome, and the typed values after a failed save, ride in a one-shot httpOnly cookie `sds_flash` (`src/lib/flash.ts`, path `/admin`, 60 s), so participant names and dates never appear in URLs, browser history or request logs. This replaces `?notice=` and `?error=` in the Phase 3 and 4 contracts.
- **Submit buttons disable while posting** (review F2): `SubmitButton` takes a `pending` prop driven by `src/components/hooks/useSubmitting.ts`, because `useFormStatus` never fires for native URL-action forms.

## Testing Strategy

### Unit Tests:

- None. There is no unit runner. The zod schemas are exercised by both the form islands and the smoke steps, and the database rules are covered by pgTAP.

### Integration Tests:

- **pgTAP** (`roster_rls.test.sql`): every RLS rule per role, the TRUNCATE and anon lock-down, every trigger and check, and the atomicity of `save_participant`.
- **Smoke over HTTP:** admin CRUD for rooms and participants, rejection paths, caregiver 403s, and caregiver direct-API reads (no dates). It runs in CI on every PR and push. The production read-only check is unchanged, and no roster data is written in production by CI.

### Manual Testing Steps:

1. Sign in as admin on desktop. Check the Polish UI and design in light mode, then switch to dark mode.
2. Create rooms (workshops and a specialist), test the duplicate-name and archive-in-use messages.
3. Create participants covering no decision, a full decision, an evaluation date and duplicate names. Edit, archive, restore and delete.
4. Repeat a few steps on a phone (390 px) and a facility tablet.
5. Sign in as a caregiver. `/admin/**` redirects, and the dashboard shows no admin navigation.

## Performance Considerations

- The data is tiny (about 32 participants, about 8 rooms). There is no pagination, and lists are sorted in the app with `Intl.Collator("pl")`.
- Frosted glass (`backdrop-filter`) is costly on low-end tablets. Use blur on cards and navigation only, not on long lists of rows, and keep the radius within the canvas's 18–24 px range.
- Self-hosted fonts load from the Worker's assets and are cached, which avoids a third-party round trip on the facility's weak connection.

## Migration Notes

- Expand-only: new types, tables, functions and policies. The deployed code does not read them, so pushing the migration before the code (the deploy order) is safe.
- Production starts empty. The manager enters the roster through the forms after the Phase 4 deploy.
- Rollback: code rolls back with `npx wrangler rollback`. The tables stay and are harmless. A schema mistake is fixed forward with a new migration.
- The home workshop answers the roadmap's open question ("what is a participant's own workshop") with "a fixed home workshop". Confirm with the manager before S-10 relies on it, and update the roadmap's open question when the change is archived.

## References

- Roadmap item: `context/foundation/roadmap.md` (S-01)
- PRD: `context/foundation/prd.md` (FR-005, FR-006, Access Control, Non-Goals)
- Lessons: `context/foundation/lessons.md` (revoke all, grant back, TRUNCATE test)
- Role and RLS pattern: `supabase/migrations/20261023200000_create_profiles_and_roles.sql`, `supabase/tests/database/profiles_rls.test.sql`
- Form and API pattern: `src/components/auth/SignInForm.tsx`, `src/pages/api/auth/signin.ts`
- Design: canvas "ŚDS Mszana Górna — aplikacja", https://claude.ai/artifact/EUmEa7EbPXX1XMqtAAVpPd (boards "Design system", "Logowanie", "Panel administratora", "Decyzje i przypomnienia")
- Archived F-01 plan: `context/archive/2026-10-23-admin-only-access/`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Data Model and Access Rules

#### Automated

- [x] 1.1 Migration applies on a fresh local database — d0cab00
- [x] 1.2 Database tests pass, including the new file — d0cab00
- [x] 1.3 Linting passes — d0cab00
- [x] 1.4 Formatting passes for changed docs — d0cab00

#### Manual

- [x] 1.5 RLS enabled and no TRUNCATE grant in local Studio — d0cab00
- [x] 1.6 Migration reviewed against lessons.md — d0cab00

### Phase 2: Design System and Polish App Shell

#### Automated

- [x] 2.1 Linting passes — d8cb65b
- [x] 2.2 Type checking passes — d8cb65b
- [x] 2.3 Build succeeds — d8cb65b
- [x] 2.4 Full smoke passes unchanged against the local preview — d8cb65b
- [x] 2.5 No English UI strings or bg-cosmic left in pages and components — d8cb65b

#### Manual

- [x] 2.6 Pages match the canvas in light and dark mode on phone and desktop — d8cb65b
- [x] 2.7 Polish wrong-password message and caregiver redirect from /admin — d8cb65b
- [x] 2.8 Navigation reachable on phone and desktop with visible focus — d8cb65b

### Phase 3: Rooms Administration

#### Automated

- [x] 3.1 Linting passes — 7884f39
- [x] 3.2 Type checking passes — 7884f39
- [x] 3.3 Build succeeds — 7884f39
- [x] 3.4 Database tests still pass — 7884f39
- [x] 3.5 Full smoke with room steps passes — 7884f39
- [x] 3.6 Read-only smoke still passes — 7884f39

#### Manual

- [x] 3.7 Admin room flow works on desktop and phone with Polish feedback — 7884f39
- [x] 3.8 Duplicate room name message keeps the typed name — 7884f39
- [x] 3.9 Rooms page reads well in light and dark mode — 7884f39

### Phase 4: Participants Administration

#### Automated

- [x] 4.1 Linting passes — d5db2dd
- [x] 4.2 Type checking passes — d5db2dd
- [x] 4.3 Build succeeds — d5db2dd
- [x] 4.4 Database tests still pass — d5db2dd
- [x] 4.5 Full smoke with participant steps passes — d5db2dd
- [x] 4.6 Read-only smoke still passes — d5db2dd

#### Manual

- [x] 4.7 Admin participant flow works with correct dates and Polish feedback — d5db2dd
- [x] 4.8 Home workshop picker and archive-in-use message behave — d5db2dd
- [x] 4.9 Caregiver is redirected from /admin/participants — d5db2dd
- [x] 4.10 Roster and form usable on phone and desktop in both modes — d5db2dd
