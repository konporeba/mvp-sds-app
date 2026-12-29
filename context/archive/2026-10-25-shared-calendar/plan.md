# Shared Calendar Implementation Plan

## Overview

Roadmap item S-08 (`context/foundation/roadmap.md`), PRD FR-014 and FR-015. The admin creates calendar events; every user sees them in a shared agenda calendar. A new event, or a changed date or time, is announced in the app (a "new" marker until the user opens the calendar) and by email to every account except the author, sent from the request that saves it.

## Current State Analysis

- **Nothing exists.** No calendar table, page, route or navigation item.
- **Patterns to reuse.** Admin CRUD: zod schema (`src/lib/schemas/rooms.ts`), service (`src/lib/services/rooms.ts`), `POST /api/admin/...` route with the one-shot flash cookie (`src/lib/flash.ts`, `src/pages/api/admin/rooms/index.ts`), an Astro page with a React island form (`src/pages/admin/rooms/index.astro`, `src/components/admin/RoomForm.tsx`).
- **Email.** `sendEmail` (`src/lib/email.ts`), one recipient per call. Accounts' addresses are in `profiles.email`; the admin's session can read all profiles (`profiles_select_own_or_admin`), other users only their own.
- **S-07 dashboard pieces.** `src/pages/dashboard.astro` composes admin-only cards (`DeadlineReminders.astro`); `AppShell.astro` builds the navigation from the role.
- **Routing.** `src/middleware.ts` guards `PROTECTED_ROUTES` (signed-in pages) and `ADMIN_ROUTES`; the service worker caches only `/participants` and `/workshop/*`, so the calendar is online-only.
- **Lessons in force** (`context/foundation/lessons.md`): revoke API grants on every new table and test that truncate fails; state derived from a mutable value needs an explicit rule for reverts; amend the plan when implementation deviates.

## Desired End State

- The admin opens `/admin/calendar`, adds an event (title, date, optional start and end time, optional note), edits or deletes it, and sees whether the email went out, with a "Wyślij ponownie" button when it did not.
- Every signed-in user has a "Kalendarz" item (with a dot when something is new) and a `/calendar` page: upcoming events grouped by day with today highlighted, and a "Starsze" section for the last 30 days. The dashboard shows how many events are new and the next few.
- Creating an event dated today or later, or changing an event's date or time to today or later, emails every account except the author and marks the event "new" for everyone else until they open `/calendar`. Editing only the title or note, deleting, and entering a past date announce nothing.
- Verify: pgTAP, Vitest, smoke pass; the manual checks in Phase 5 pass on a device.

### Key Discoveries

- An event's "new" state is derived from `announced_at`, which only a trigger writes, so no client can fake or skip an announcement. A title-only edit leaves `announced_at` alone; a date or time change bumps it, so the event is new again (the revert rule from the lessons is explicit: changing a time back also announces).
- `calendar_seen` holds one `seen_at` per user. A user without a row counts as having seen everything before their profile was created, so a new account does not start with a pile of "new" events.
- The admin never sees their own announcements as new: the view excludes events announced by the viewer.

## What We're NOT Doing

- No multi-day events, recurrence, location or attachments; a multi-day event is entered per day.
- No month grid and no personal reminders for events.
- No automatic email retry and no cron involvement: a failed send is shown to the admin, who resends by hand (a resend emails all recipients again, so some may get it twice).
- No per-event read state; "seen" is all-or-nothing per user.
- No offline calendar (the service worker is unchanged).
- No notification for edits to title or note, for deletes, or for events dated before today.
- No change to who may write what: admin writes events, everyone reads, each user writes only their own `seen_at`.

## Implementation Approach

Database first (additive migration, rules tested in pgTAP), then the server logic and routes, then the admin screens, then the user calendar and indicators, then smoke, docs and the device check.

Rules the database implements:

- `calendar_events(id, title, starts_on date, starts_at time null, ends_at time null, note text null, created_by, announced_at, announced_by, notified_at, email_failed, created_at, updated_at)`; `ends_at` requires `starts_at` and must be later; times are Warsaw wall-clock time, no zone stored.
- A before-insert/update trigger sets `announced_at = now()` and `announced_by = auth.uid()` on insert when `starts_on >= facility_today()`, and on update when `starts_on`, `starts_at` or `ends_at` changed and the new `starts_on >= facility_today()`; whenever it announces it also resets `notified_at` and `email_failed`. Otherwise it leaves them untouched.
- An event is new for a user when `announced_at > coalesce(seen_at, profile created_at)`, `announced_by <> user`, and `starts_on >= facility_today()`.

## Critical Implementation Details

- **Expand-only migration.** New tables, view and function only; the deployed code ignores them.
- **The save does the email.** The saving request reads the recipient addresses with the admin's own session (RLS), sends one message per recipient in parallel, then records the outcome; the service-role client is not involved. The event is saved even when sending fails.
- **Seen on read.** The `/calendar` page records `seen_at` after it has read the list, so the "new" markers show once on that visit and are gone on the next.

## Phase 1: Database — events, seen time, announce rules

### Overview

The event store, the announce rules and the "new" view, all behind RLS.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261026140000_calendar_events.sql` (timestamp adjustable)

**Intent**: Add the two tables, the trigger and the view.

**Contract**:

- `calendar_events` as above: `title` 1–120 chars trimmed, `note` ≤ 500, `created_by uuid references auth.users on delete set null`, `updated_at` maintained by the trigger. Index on `starts_on`.
- `calendar_seen(user_id uuid primary key references auth.users on delete cascade, seen_at timestamptz not null)`.
- RLS on both: every signed-in user reads events; only the admin inserts, updates (`title, starts_on, starts_at, ends_at, note, notified_at, email_failed`; the trigger-owned columns are not granted) and deletes; each user selects, inserts and updates only their own `calendar_seen` row. `revoke all` on both tables from `anon, authenticated`, then grant back exactly what the policies cover.
- View `new_calendar_events` (`security_invoker = true`): the events that are new for `auth.uid()` per the rule above; granted to `authenticated`.
- Function `mark_calendar_seen()` (security invoker): upserts the caller's `seen_at = now()`; executable by `authenticated`.

#### 2. pgTAP

**File**: `supabase/tests/database/calendar_rls.test.sql`

**Intent**: Prove access rules and announce rules.

**Contract**: Cases: admin creates, a caregiver cannot insert/update/delete (and reads all); a caregiver can write only their own seen row; trigger-owned columns cannot be set by the client; event today and in the future is announced, a past date is not; changing the time or date bumps `announced_at` and resets `notified_at`; a title-only edit does not; changing a future event to a past date does not announce; the view shows an announced event to a caregiver, not to its author, and not after `mark_calendar_seen()`; a user without a seen row does not see events announced before their profile existed; a second announcement after a change shows again; ends_at before starts_at is refused; `authenticated` cannot truncate either table (42501).

### Success Criteria:

#### Automated Verification:

- Migration applies on a fresh reset: `npx supabase db reset`
- Database tests pass: `npx supabase test db`

#### Manual Verification:

- Review that the migration only adds (no drop/rename or changed existing policy)

**Implementation Note**: pause for confirmation after this phase.

---

## Phase 2: Server — schema, service, email and routes

### Overview

Everything the screens call, tested without a browser.

### Changes Required:

#### 1. Schema and types

**File**: `src/lib/schemas/calendar.ts`, `src/types.ts`

**Intent**: One zod schema shared by the form and the routes; event types for the screens.

**Contract**: `eventSchema` with `title`, `date` (YYYY-MM-DD), optional `startTime` and `endTime` (HH:MM, end only with start and after it), optional `note`; empty form fields become null. Types `CalendarEvent` and `NewEventCount`.

#### 2. Service and email text

**File**: `src/lib/services/calendar.ts`, `src/lib/calendar.ts`, `src/lib/calendar.test.ts`

**Intent**: Database access with the signed-in client, and the pure text helpers.

**Contract**: Service: `listUpcoming`, `listRecent` (last 30 days), `getEvent`, `createEvent`, `updateEvent`, `deleteEvent`, `markSeen`, `listNewEvents`, `listRecipients` (profiles with an address except the caller). Helpers: `eventWhen(event)` ("pt., 30.10.2026, 09:00–14:00"), `buildAnnouncement(event, kind)` returning subject and text for kind `new` or `changed` ("ŚDS: nowe wydarzenie — …", "… zmieniono termin"), `groupByDay`. Vitest: time formatting with and without end, announcement texts, grouping and today.

#### 3. Notifier

**File**: `src/lib/services/calendar-notify.ts`, `src/lib/services/calendar-notify.test.ts`

**Intent**: Send the announcement and record the outcome.

**Contract**: `announceEvent(supabase, event, kind, sendEmail = default)` sends one message per recipient in parallel, then updates `notified_at` (all sent) or `email_failed` (count) on the event; returns `{ sent, failed }`; no recipients counts as sent. Vitest with a fake mailer: all sent, partial failure, no recipients, no address list error.

#### 4. Routes

**File**: `src/pages/api/admin/calendar/index.ts`, `src/pages/api/admin/calendar/[id].ts`, `src/pages/api/admin/calendar/[id]/delete.ts`, `src/pages/api/admin/calendar/[id]/resend.ts`

**Intent**: Admin POST routes following the rooms routes (uppercase `POST`, zod, flash cookie, redirect to the list).

**Contract**: Create and update save, then announce when the saved row's `announced_at` is new or changed (compare before and after on update) and flash "Dodano wydarzenie. Wysłano e-mail do N osób." or an error line when sending failed; delete removes; resend re-announces with kind `new` (or `changed` when the event had been edited after creation, tracked by `updated_at > created_at`).

### Success Criteria:

#### Automated Verification:

- `npm test`, `npm run lint`, `npx astro check`

#### Manual Verification:

- None beyond Phase 3.

---

## Phase 3: Admin screens

### Overview

The manager manages events.

### Changes Required:

#### 1. Admin calendar page and form

**File**: `src/pages/admin/calendar/index.astro`, `src/pages/admin/calendar/[id].astro`, `src/components/admin/EventForm.tsx`, `src/components/AppShell.astro`, `src/pages/admin/index.astro`

**Intent**: List, create, edit and delete events; show the email status.

**Contract**: `/admin/calendar` lists all events (upcoming first, then past) with each event's status ("wysłano" / "e-mail nie wysłany (K)" with a resend button / "bez powiadomienia" for past dates); a create form above the list; `/admin/calendar/[id]` edits one event and deletes it with a confirm step. `EventForm` validates with `eventSchema`, native POST like `RoomForm`, Tailwind via `cn()`, Polish copy, 44 px targets. Admin navigation gets "Kalendarz" (admin entry) and the admin index links to it.

### Success Criteria:

#### Automated Verification:

- `npm run lint`, `npx astro check`, `npm test`, `npm run build`

#### Manual Verification:

- Create an event: it appears, the email arrives in Mailpit for another account, none for the admin
- Change the time: a "zmieniono termin" email goes out; change only the title: none
- A past date saves with "bez powiadomienia"; delete removes the event
- With email broken, the event saves, shows "e-mail nie wysłany", and resend works after the fix

---

## Phase 4: User calendar, indicators and navigation

### Overview

Everyone can see the calendar and what is new.

### Changes Required:

#### 1. Calendar page

**File**: `src/pages/calendar/index.astro`, `src/components/CalendarAgenda.astro`, `src/middleware.ts`

**Intent**: The agenda for every signed-in user.

**Contract**: `/calendar` is added to `PROTECTED_ROUTES`. The page lists upcoming events grouped by day (today highlighted, a "Nowe" badge on events new for the user), then "Starsze" (last 30 days) collapsed; each event shows title, time and note. After reading the list the page calls `mark_calendar_seen()`. Empty state "Brak wydarzeń". Heading and landmarks accessible; works at phone width.

#### 2. Indicators and nav

**File**: `src/components/AppShell.astro`, `src/pages/dashboard.astro`, `src/components/NewEvents.astro`

**Intent**: Show new events outside the calendar page.

**Contract**: "Kalendarz" nav item for caregivers and admin with a dot (with accessible text) when `listNewEvents` is non-empty; the dashboard shows a "N nowych wydarzeń" card linking to `/calendar` with the titles of up to three, and the next three upcoming events. A failed query hides the indicators and never breaks the page.

### Success Criteria:

#### Automated Verification:

- `npm run lint`, `npx astro check`, `npm test`, `npm run build`

#### Manual Verification:

- A caregiver sees the dot and the dashboard card after the admin creates an event; opening `/calendar` shows "Nowe" once and clears the dot
- The author (admin) never sees their own event as new
- A new account does not start with old events marked new
- The page reads well on a phone and a tablet

---

## Phase 5: Smoke, docs and device check

### Overview

Cover the HTTP contract, document the feature and check it on a device.

### Changes Required:

#### 1. Smoke

**File**: `scripts/smoke.mjs`

**Intent**: Create an event as the admin, read the announcement from Mailpit, and check what a caregiver sees.

**Contract**: Steps: admin creates an event for tomorrow; the caregiver's address has an announcement email (found by subject, deleted afterwards like the account email); the caregiver's `/calendar` names the event; the new-events view shows it for the caregiver and not for the admin; changing the time sends a "zmieniono termin" email; a title-only edit sends none; an event with a past date sends none; the caregiver cannot POST to `/api/admin/calendar` (403); cleanup deletes the events.

#### 2. Docs

**File**: `README.md`, `AGENTS.md`

**Intent**: README "Calendar" section (what is announced, how email status and resend work); AGENTS.md hard rule for calendar announcements (trigger-owned columns, new = announced after seen, admin-only writes).

### Success Criteria:

#### Automated Verification:

- All CI checks: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db`
- Smoke passes: `npm run smoke`

#### Manual Verification:

- In production an event created by the admin reaches a real caregiver inbox, and the dot on the caregiver's device clears after opening the calendar

---

## Testing Strategy

### Unit Tests:

- Text helpers (time ranges, announcements, grouping); the notifier with a fake mailer.

### Integration Tests:

- pgTAP for access, announce rules, the new view and revert behaviour.
- Smoke over HTTP and Mailpit for create, change, title-only edit, past date and the caregiver view.

### Manual Testing Steps:

1. Create, change the time, change only the title, enter a past date; check the emails and the markers.
2. Break the email setting; save; resend after the fix.
3. Open `/calendar` as a caregiver on a phone and a tablet.

## Performance Considerations

A handful of accounts: up to about ten parallel emails per save, each capped by the 10 s email timeout. The agenda reads one bounded query (last 30 days and later).

## Migration Notes

Additive only. Existing accounts have no `calendar_seen` row; their baseline is their profile creation time, so on first use they see events created after their account that they have not opened, which is all of them: acceptable and expected for the first release.

## Risks & Assumptions

- Sending inside the request makes saving as slow as the slowest recipient (bounded at 10 s); acceptable for under ten accounts, a candidate for the cron if the list grows.
- A resend emails everyone again.
- Marking seen on the page's GET means a prefetch could clear the marker; the app has no prefetching.
- Staff must have an email address on their profile; accounts without one get no message and still see the in-app marker.

## References

- Roadmap: `context/foundation/roadmap.md` (S-08), PRD FR-014, FR-015
- Patterns: `src/pages/admin/rooms/index.astro`, `src/components/admin/RoomForm.tsx`, `src/pages/api/admin/rooms/index.ts`, `src/lib/services/rooms.ts`, `src/lib/email.ts`, `src/components/DeadlineReminders.astro`
- Prior plan: `context/archive/2026-10-25-deadline-reminders/plan.md`

## Addendum (implementation)

- Phase 1 adds an `announce_kind` column (`'new'` or `'changed'`) set by the trigger together with `announced_at`. The resend route reads it instead of comparing `updated_at` with `created_at`, because recording the email outcome would otherwise make every event look edited.
- The admin navigation does not get a "Kalendarz" item: the mobile bar already holds seven entries for the admin, so the calendar is reached from a tile on `/admin` (like Grupy). The staff navigation item is added in Phase 4.
- `updated_at` moves only when title, date, times or note change, not when `notified_at` / `email_failed` are written.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — events, seen time, announce rules

#### Automated

- [x] 1.1 Migration applies on a fresh reset: `npx supabase db reset` — baf2e64
- [x] 1.2 Database tests pass: `npx supabase test db` — baf2e64

#### Manual

- [x] 1.3 Migration only adds (no drop/rename or changed existing policy) — baf2e64

### Phase 2: Server — schema, service, email and routes

#### Automated

- [x] 2.1 Unit tests pass: `npm test` — 55bae14
- [x] 2.2 Lint and types pass: `npm run lint`, `npx astro check` — 55bae14

### Phase 3: Admin screens

#### Automated

- [x] 3.1 Lint, types, tests and build pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build` — 90c3537

#### Manual

- [x] 3.2 Creating an event emails other accounts and not the admin — 90c3537
- [x] 3.3 A time change emails "zmieniono termin"; a title-only edit does not — 90c3537
- [x] 3.4 A past date saves without notification; delete removes the event — 90c3537
- [x] 3.5 With email broken the event saves, shows "e-mail nie wysłany", and resend works after the fix — 90c3537

### Phase 4: User calendar, indicators and navigation

#### Automated

- [x] 4.1 Lint, types, tests and build pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build` — 01abd08

#### Manual

- [x] 4.2 A caregiver sees the dot and dashboard card; opening the calendar shows "Nowe" once and clears the dot — 01abd08
- [x] 4.3 The author never sees their own event as new; a new account starts with none marked new — 01abd08
- [x] 4.4 The calendar reads well on a phone and a tablet — 01abd08

### Phase 5: Smoke, docs and device check

#### Automated

- [x] 5.1 All CI checks pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db` — d2edf91
- [x] 5.2 Smoke passes: `npm run smoke` — d2edf91

#### Manual

- [x] 5.3 In production an event reaches a real caregiver inbox and the dot clears after opening the calendar — d2edf91
