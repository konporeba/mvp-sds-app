# Workshop Attendance Implementation Plan

## Overview

This is roadmap item S-04 (`context/foundation/roadmap.md`), PRD FR-008 and FR-009. A caregiver opens their workshop and sees the participants who are in it today, with a count. They then mark each one present or absent. The screen follows the "Obecność" board of the mvp-sds canvas (`project/Obecnosc.dc.html`).

The participants listed are those whose group the rotation places in that workshop in the current week. Any staff member can switch to another workshop (the switcher in the design), and the admin can open the screen too. Marks are stored per participant per day, together with the room they were made in. This is the record that S-05 (moves), S-06 (offline queue) and S-10 (monthly totals per "own workshop") build on.

## Current State Analysis

- **`/workshop` is a placeholder.** It shows the caregiver's workshop name and the text "Lista uczestników pojawi się tu wkrótce" (`src/pages/workshop.astro:39`). The middleware sends the admin away from it (`src/middleware.ts:65`), and caregivers land on it after signing in (`src/lib/landing.ts:5`).
- **Who belongs where already works.** `getRotation()` (`src/lib/services/rotation.ts:41`) returns the plan and the hand-set `currentWeek`. `workshopFor()` (`src/lib/rotation.ts:56`) maps a group to its workshop in a week, and `isWeekStale()` (`src/lib/rotation.ts:43`) implements the Monday-in-Warsaw rule. `/participants` already shows "this week's workshop" using these, with no stale-week warning (`src/pages/participants/index.astro:25`).
- **There is no attendance data.** No table, no endpoint and no client code exist.
- **All writes so far are admin-only form posts.** They follow the form POST → service → flash → redirect pattern (`src/lib/admin-action.ts`). There is no JSON API, no caregiver write and no polling. The only React islands are forms (`client:load`).
- **Caregivers read all active participants, rooms and the rotation**, but only their own profile (`profiles_select_own_or_admin`). Each caregiver has at most one `workshop_room_id` (S-02).
- **Profile deletion.** `profiles.id` cascades from `auth.users`, so a foreign key from marks to `profiles` must not block deleting an account.
- **History errors are already mapped.** Deleting a participant or room that history references fails with `23503`, and that is mapped to a Polish "in use / has history" message (`src/lib/services/participants.ts:16`, `src/lib/services/rooms.ts:10`).
- **Smoke coverage.** `scheduleSteps` in `scripts/smoke.mjs:438` already builds a plan, sets the week and signs in a caregiver. The cleanup deletes the smoke participants and rooms (`scripts/smoke.mjs:713`).

## Desired End State

- **A caregiver with an assigned workshop.** Signing in lands on `/workshop`, which redirects to `/workshop/<their room id>`. They see:
  - the "Obecność" header with today's date;
  - a hero with a ring showing present / listed, the workshop name as a switcher, and chips for the number absent and the number "do sprawdzenia";
  - one row per participant whose group is in that workshop in the current rotation week.

  Each row has a ✓ (Obecny) / ✗ (Nieobecny) toggle. Tapping one saves it at once with no page reload; tapping the active one again clears it. The row's subtitle reads "Obecny · od 8:05", "Nieobecny dziś" or "Do sprawdzenia".
- **Switching workshops.** Opening the switcher lists every active workshop. Choosing one opens `/workshop/<id>`, and marks made there work the same way.
- **Freshness.** Another device marking the same workshop shows up within about 10 seconds while the tab is visible. Returning to the tab refreshes at once.
- **Stale week.** If the admin hasn't set the rotation week since Monday (Warsaw time), the screen still lists the last set week. It shows a warning that the list may be out of date. If no week has ever been set, the list is empty and the screen says why.
- **The admin.** `/workshop` shows a picker of all active workshops, reachable from a nav item "Obecność". The admin can mark like a caregiver. The dashboard shows how many active participants have no workshop this week (no group, or a group with no cell), with a link to fix it.
- **Database rules.** The database refuses:
  - a mark for any day other than today (Warsaw);
  - a mark for a room that isn't the participant's group's workshop in the current week;
  - a mark for an archived participant;
  - a mark carrying another user's id as `marked_by`.

  pgTAP proves each refusal, and the smoke test proves the HTTP flow.

### Key Discoveries:

- **The rotation helpers are pure.** `workshopFor()` and `isWeekStale()` take the `Rotation` object, so the list and the warning can be computed server-side from one `getRotation()` call (`src/lib/rotation.ts:43-59`).
- **Warsaw date.** `warsawDate()` already exists in `src/lib/rotation.ts:26` but isn't exported. "Today" for marks must come from the same Europe/Warsaw rule in SQL and in TS.
- **Security definer triggers.** Integrity triggers raise `check_violation` with a stable message key that `failure()` maps to Polish (`src/lib/services/result.ts:17`). The new trigger follows the same convention, for example `supabase/migrations/20261024213712_create_group_rotation.sql:510`.
- **Multi-step writes go through `security invoker` RPCs**, so RLS still applies (`save_rotation_grid`, `set_rotation_week`).
- **Grants.** Revoke all from `anon` and `authenticated`, grant back only what the policies cover, and assert in pgTAP that truncate fails (`context/foundation/lessons.md`).
- **Middleware.** `PROTECTED_ROUTES` redirects to sign-in, and `/api/admin` returns a JSON 403 (`src/middleware.ts:6-75`). A non-admin JSON API needs its own 401/403 branch.
- **Hooks go in `src/components/hooks/`.** Class names are merged with `cn()`, and there are no Next.js directives (AGENTS.md).
- **Design.** The canvas board has a 44 px toggle pair inside a track, an "Uczestnicy · N" section label, and absent avatars at half opacity. Its "u specjalisty" chip and "Wrócił" button belong to S-05. Its search button and bottom nav are not part of this change (AppShell already provides the nav).

## What We're NOT Doing

- **Moves.** No moves to specialist rooms, no "u specjalisty" chip and no "Wrócił" button (S-05).
- **Live push.** No Supabase Realtime: freshness comes from 10 s polling (S-05 replaces it).
- **Offline.** No offline queue and no device-recorded day or time. Marks are for the server's today (S-06).
- **Past days.** No editing of past days, by anyone. Paper stays the record for corrections.
- **Assignments.** No multiple workshop assignments per caregiver. The switcher covers two-workshop staff and cover days.
- **Unassigned participants.** Participants with no group, or whose group has no workshop this week, can't be marked anywhere ("Bez pracowni" list rejected). The admin is warned instead.
- **Reporting and history.** No monthly totals or printing (S-10, FR-017), and no history of changed or cleared marks. The row holds the latest state, and clearing deletes it.
- **Search.** No participant search (the design's search button).
- **Admin overview.** No "all workshops at once" view for the admin (S-05, FR-011).
- **Deprecated column.** No changes to `participants.home_room_id`.

## Implementation Approach

1. **Data first.** One table, `attendance_marks`, keyed by (participant, day). It records the status, the room the mark was made in, who made it and when. All writes go through one `security invoker` RPC, `set_attendance(participant, room, status)`, which upserts the row, or deletes it when the status is null. RLS pins writes to today and to the caller's own id. A `security definer` trigger checks that the room is the participant's group's workshop in the current week. That makes the stored room the participant's "own workshop" by construction, which is what S-10 counts.
2. **One server read model.** `getWorkshopAttendance(supabase, roomId)` builds the whole screen: room, week, stale flag, participants and today's marks. Both the SSR page and `GET /api/attendance` use it, so the first render and every poll show identical data. `POST /api/attendance` validates with zod and calls the RPC.
3. **UI.** The page (`/workshop/[roomId]`) is Astro: header, switcher, warnings. The hero and list are one React island, `AttendanceList`, that applies taps optimistically, reverts on failure and polls while the tab is visible. The island owns a single `send(mark)` function, the seam where S-06 inserts its offline queue.

## Critical Implementation Details

**Today and the week.** "Today" is the Europe/Warsaw calendar date on both sides: `public.facility_today()` in SQL and an exported Warsaw-date helper in `src/lib/rotation.ts`. The list uses `rotation.currentWeek` even when it's stale, matching the trigger's check. If the two used different rules, a caregiver could see a participant and then be refused when marking them.

**Polling must not undo a tap.** While a write for a row is in flight, a poll response must not overwrite that row. A poll that started before a write finished can return the old state. Track pending participant ids, and merge poll data only for rows without a pending write.

**Smoke cleanup order.** Marks reference participants and rooms with `on delete restrict`. The smoke cleanup must delete the smoke participants' marks (service role) before deleting the participants and rooms, or the cleanup fails.

## Phase 1: Database — attendance marks

### Overview

This phase adds the table, the rules, the RPC, RLS and the pgTAP tests. It adds objects only, so the deployed code is unaffected.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261025140000_create_attendance_marks.sql`

**Intent**: Store one attendance mark per participant per day, writable by any staff member for today only, in the participant's current rotation workshop only. The header comment follows the existing migrations: what each object is, who reads and writes it, and the message keys.

**Contract**:

- **`attendance_status` enum:** `public.attendance_status` with the values `('present', 'absent')`.
- **`facility_today()`:** `public.facility_today() returns date`, stable, `security invoker`, `search_path = ''`. It returns `(now() at time zone 'Europe/Warsaw')::date`. Execute is granted to `authenticated` (policies call it), and revoked from `public` and `anon`.
- **Table `public.attendance_marks`:**
  - `participant_id uuid not null references participants(id) on delete restrict`;
  - `day date not null default public.facility_today()`;
  - `status attendance_status not null`;
  - `room_id uuid not null references rooms(id) on delete restrict`;
  - `marked_by uuid default auth.uid() references profiles(id) on delete set null`;
  - `marked_at timestamptz not null default now()`;
  - primary key `(participant_id, day)`;
  - indexes on `(day, room_id)` and `marked_by`.
- **Trigger `check_attendance_mark()`** (`security definer`, before insert or update). It raises `check_violation` with these keys:
  - `attendance_participant_archived` when the participant is archived;
  - `attendance_room_not_current` when no week is set, the participant has no group, or the group's cell for `rotation_state.current_week` is not `new.room_id`.

  The room-kind and archived checks follow from the rotation: only active workshops can be plan columns. Execute is revoked from `public`, `anon` and `authenticated`.
- **RPC `public.set_attendance(p_participant_id uuid, p_room_id uuid, p_status attendance_status)`** returns `timestamptz`, `security invoker`. With a null status it deletes today's row for the participant and returns null. Otherwise it upserts on `(participant_id, day)`, setting `status`, `room_id`, `marked_by = auth.uid()` and `marked_at = now()`, and returns `marked_at`. Execute is granted to `authenticated` only.
- **RLS**, enabled, with these policies for `authenticated` (same for admin and caregivers):
  - select: `using (true)`;
  - insert: `with check (day = (select public.facility_today()) and marked_by = (select auth.uid()))`;
  - update: using `day = today`, with check `day = today and marked_by = auth.uid()`;
  - delete: `using (day = (select public.facility_today()))`.
- **Grants**: `revoke all … from anon, authenticated`, then grant `select, insert, update, delete` to `authenticated`.

#### 2. Database tests

**File**: `supabase/tests/database/attendance_rls.test.sql`

**Intent**: Prove the access and integrity rules, using the setup style of `rotation_rls.test.sql`: demote any local admin, start from a known plan, and roll back at the end.

**Contract**: The tests cover:

- **Writes that succeed:**
  - a caregiver marks present in the participant's current workshop; the row holds `marked_by` and the room;
  - a caregiver changes the mark to absent (same row, newer `marked_at`);
  - a caregiver clears it with a null status (the row is gone);
  - the admin marks too;
  - a second caregiver overwrites the first's mark (last write wins; `marked_by` changes).
- **Refusals with a message key:**
  - another room, giving `attendance_room_not_current`;
  - no current week, giving `attendance_room_not_current`;
  - a participant without a group, giving `attendance_room_not_current`;
  - an archived participant, giving `attendance_participant_archived`.
- **Refusals by RLS** (42501, or no row affected):
  - a direct insert for yesterday;
  - a direct insert with another user's `marked_by`;
  - an update or delete of yesterday's row (seeded as postgres).
- **Reads and grants:**
  - caregivers read all marks;
  - `anon` reads nothing;
  - `truncate` is refused for `authenticated` (42501).
- **Restrict deletes:** deleting a participant or room that has a mark fails with 23503.
- **Deleting a profile's auth user** sets `marked_by` to null and keeps the mark.

### Success Criteria:

#### Automated Verification:

- Migration applies cleanly on a fresh stack: `npx supabase db reset`
- Database tests pass: `npx supabase test db`
- Existing smoke still passes: `npm run smoke`

#### Manual Verification:

- In Supabase Studio, `attendance_marks` shows RLS enabled with four policies, and grants without TRUNCATE.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Server — service, API and middleware

### Overview

This phase covers the types, validation, read model and write path, plus the JSON endpoints and the access rules for them.

### Changes Required:

#### 1. Types

**File**: `src/types.ts`

**Intent**: Shared shapes for marks and the workshop screen.

**Contract**:

- `AttendanceStatus = "present" | "absent"` mirrors the enum.
- `AttendanceMark { status; markedAt }`.
- `WorkshopAttendance` contains:
  - `room: { id; name }`;
  - `week: number | null`;
  - `weekStale: boolean`;
  - `participants: { id; firstName; lastName; groupName; mark: AttendanceMark | null }[]`, sorted by last name then first name (Polish collation).

#### 2. Rotation helpers

**File**: `src/lib/rotation.ts`

**Intent**: Export the Warsaw "today" used for reading marks, and compute who has no workshop this week (for the admin warning).

**Contract**:

- `facilityToday(now = new Date()): string` returns "YYYY-MM-DD", built on the existing `warsawDate`.
- `participantsWithoutWorkshop(rotation, participants, week): Participant[]` returns active participants with no group, or whose group has no cell that week.

#### 3. Validation

**File**: `src/lib/schemas/attendance.ts`

**Intent**: zod schemas for the endpoint input.

**Contract**:

- `markSchema`: `{ participantId: z.uuid(), roomId: z.uuid(), status: z.enum(["present", "absent"]).nullable() }`.
- The `GET` query uses `roomId` with `idSchema`.

#### 4. Attendance service

**File**: `src/lib/services/attendance.ts`

**Intent**: The one read model the page and the poll share, and the write that calls the RPC.

**Contract**:

- `getWorkshopAttendance(supabase, roomId): Promise<ServiceResult<WorkshopAttendance | null>>` returns null when the room isn't an active workshop. It reads, in parallel:
  - the room;
  - `getRotation()`;
  - active participants with their group;
  - `attendance_marks` for `facilityToday()`.

  It keeps the participants whose group's cell in `currentWeek` is this room. It uses `isWeekStale()` for `weekStale`. When no week is set, the participant list is empty.
- `setAttendance(supabase, input): Promise<ServiceResult<AttendanceMark | null>>` calls `set_attendance`. It maps `attendance_room_not_current` to "Plan zajęć się zmienił — odśwież listę." and `attendance_participant_archived` to "Ten uczestnik jest zarchiwizowany."; anything else goes through the generic `failure()` path.
- `listWorkshops(supabase)`: active rooms of kind workshop, by name, for the switcher and the picker. It reuses `listRooms` and filters.

#### 5. API endpoint

**File**: `src/pages/api/attendance.ts`

**Intent**: The JSON interface for the island: one poll endpoint and one mark endpoint.

**Contract**:

- `GET /api/attendance?roomId=<uuid>` returns:
  - 200 with a `WorkshopAttendance` body;
  - 400 for a malformed id;
  - 404 for a room that isn't an active workshop;
  - 503 when the database client is missing.
- `POST /api/attendance` takes a JSON body matching `markSchema` and returns:
  - 200 `{ mark: AttendanceMark | null }`;
  - 400 `{ error }` for invalid input;
  - 409 `{ error }` for `attendance_room_not_current`;
  - 422 `{ error }` for an archived participant;
  - 500 `{ error }` otherwise.

  Errors carry the Polish message from the service.
- Both handlers are uppercase exports.

#### 6. Middleware

**File**: `src/middleware.ts`

**Intent**: Let the admin open workshops, and protect the new API with JSON responses instead of redirects.

**Contract**:

- Remove the admin redirect from `/workshop`.
- Add `/api/attendance` to a new `PROTECTED_API_ROUTES` list. No user returns 401 JSON `{ error: "Zaloguj się ponownie." }`; a user with no role returns 403 JSON.
- `/workshop` stays in `PROTECTED_ROUTES`, which also covers `/workshop/<id>`.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`
- Database tests still pass: `npx supabase test db`

#### Manual Verification:

- Signed in as a caregiver, `curl`/devtools `GET /api/attendance?roomId=<plan workshop>` returns the week's participants. `POST` with `status: "present"` returns `markedAt`, and a second `GET` shows the mark.
- Signed out, both calls return 401 JSON (not a redirect).

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Attendance screen

### Overview

This phase builds the design's "Obecność" screen, the workshop switcher and picker, the admin entry points, and the warnings.

### Changes Required:

#### 1. Workshop routes

**File**: `src/pages/workshop.astro` → replaced by `src/pages/workshop/index.astro` and `src/pages/workshop/[roomId].astro`

**Intent**: `/workshop` stays the caregiver's landing page. It either goes straight to their workshop, or lets the admin or an unassigned caregiver pick one. `/workshop/<id>` is the attendance screen.

**Contract**:

- **`/workshop/index.astro`:**
  - A caregiver with an active assigned workshop gets a 302 to `/workshop/<workshop_room_id>`.
  - Otherwise the page renders a picker: a list of links to every active workshop. Unassigned caregivers also see the existing "Nie masz przypisanej pracowni…" notice above it.
  - When there are no workshops, it shows an empty state.
- **`/workshop/[roomId].astro`:**
  - A malformed id gives a 404. A room that isn't an active workshop renders "Nie znaleziono pracowni" with a link back to `/workshop`.
  - Otherwise it renders:
    - an `AppShell` titled "Obecność", with today's date in Polish (e.g. "Piątek, 23 października") as the subtitle;
    - the caregiver stale-week warning (below);
    - the switcher;
    - the `AttendanceList` island, `client:load`, with the SSR `WorkshopAttendance` as its initial data.
- `getOwnWorkshopName` in `src/lib/services/accounts.ts` becomes a lookup of the own workshop's id and name, since the index needs the id.

#### 2. Workshop switcher

**File**: `src/components/WorkshopSwitcher.astro`

**Intent**: The design's workshop name with a chevron, which opens a list of all active workshops.

**Contract**:

- A no-JS disclosure (`<details>`/`<summary>`) with the current workshop name as the summary.
- Inside, one link per active workshop, with `aria-current="page"` on the current one and 44 px targets.

#### 3. Stale-week notice for staff

**File**: `src/components/WeekReminder.astro`

**Intent**: Reuse the reminder for caregivers, with wording that tells them what it means for the list.

**Contract**: Add a prop `audience: "admin" | "staff"`, defaulting to `"admin"`. The staff wording is:

- stale: "Tydzień rotacji nie został ustawiony w tym tygodniu — lista może być nieaktualna. Daj znać administratorowi.";
- unset: "Tydzień rotacji nie jest ustawiony — nie wiadomo, kto jest w tej pracowni."

Staff never get the link to the plan.

#### 4. Attendance island

**File**: `src/components/attendance/AttendanceList.tsx`

**Intent**: The design's hero and list as one island, so the counts follow taps instantly.

**Contract**:

- **Props**: `initial: WorkshopAttendance`.
- **Hero**: a ring with present / listed, the label "Obecni w pracowni", and chips "{n} nieobecnych" and "{n} do sprawdzenia" (Polish plural forms).
- **List**: "Uczestnicy · N", then one row per participant:
  - initials avatar (half opacity when absent);
  - name;
  - subtitle "Obecny · od HH:MM" (Warsaw time), "Nieobecny dziś" or "Do sprawdzenia", shown with colour, a dot and the word;
  - a toggle pair of real `<button>`s with `aria-pressed` and `aria-label` "Obecny"/"Nieobecny".
- **Tapping**: tapping the active button sends `status: null`. A single `send(mark)` function applies the change optimistically, POSTs, and on failure reverts the row and shows the error message in a `role="alert"` line.
- **Empty states**: when there are no participants, a message names the reason (no week set, or no group in this workshop this week).
- Classes are merged with `cn()`.

#### 5. Polling hook

**File**: `src/components/hooks/useAttendancePolling.ts`

**Intent**: Refresh the island's data from `GET /api/attendance` every 10 s while the tab is visible, and immediately when it becomes visible again.

**Contract**:

- `useAttendancePolling(roomId, onData, pendingIds)`:
  - stops polling while `document.hidden`;
  - aborts the in-flight request on unmount;
  - leaves rows with a pending write untouched when merging (see Critical Implementation Details).
- A 401 surfaces "Sesja wygasła — zaloguj się ponownie." with a link to sign in.

#### 6. Admin entry points and warning

**Files**: `src/components/AppShell.astro`, `src/pages/dashboard.astro`

**Intent**: Give the admin a way into attendance, and flag participants who can't be marked anywhere.

**Contract**:

- **AppShell**: the admin nav gains "Obecność" → `/workshop` (icon `ClipboardCheck`). The caregiver item keeps "Pracownia" → `/workshop`. The active state also matches `/workshop/<id>`, which already happens through `startsWith`.
- **Dashboard (admin only)**: when the week is set and `participantsWithoutWorkshop` is non-empty, a warning appears: "{n} uczestników nie ma pracowni w tym tygodniu (brak grupy albo grupa bez pracowni w planie)". It links to the plan, `/admin/schedule`, and uses Polish plural forms.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`

#### Manual Verification:

- On a phone-width viewport, a caregiver lands on their workshop and sees the plan's participants. Marking present, absent and clearing each take one tap, with no reload, and the ring and chips follow.
- Marking in one browser shows up in a second browser on the same workshop within about 10 s. Hiding the tab stops the requests (devtools network).
- Throttling the network to offline and tapping reverts the row with an error. Restoring the network and tapping again saves.
- Switching workshop with the switcher works, and marks made there persist after a reload.
- After setting the week to last Monday's date (or clearing it), the staff warning shows. With no week set, the list is empty with the reason.
- The admin opens "Obecność" → picker → a workshop, and marks. The dashboard warning counts a participant without a group.
- Light and dark mode both match the canvas board's look, with 44 px targets.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: Smoke and docs

### Overview

This phase adds HTTP coverage of the flow and access rules, and records what S-04 settled for later slices.

### Changes Required:

#### 1. Smoke test

**File**: `scripts/smoke.mjs`

**Intent**: Cover the attendance flow end to end over HTTP, and keep cleanup working now that marks restrict deletes.

**Contract**: In `scheduleSteps`, after the caregiver signs in again (the participant is in `roomA` this week):

- `GET /api/attendance?roomId=<roomA>` returns 200 listing the participant;
- `POST` with present returns 200 with `markedAt`;
- a `GET` shows the mark;
- `POST` with a null status clears it;
- `POST` for another plan workshop returns 409;
- a malformed body returns 400;
- `/workshop/<roomA>` renders 200 naming the participant;
- signed out, `GET /api/attendance` returns 401;
- the admin `GET`s `/workshop`, which returns 200 (picker, no redirect).

Other changes:

- **Existing steps:** "workshop page shows the caregiver's workshop" now expects a 302 to `/workshop/<id>` and then 200. "workshop page renders for caregiver" (unassigned) still expects 200, now the picker.
- **Cleanup:** before deleting the participants, it deletes the `attendance_marks` of the smoke participants with the service role.
- The production read-only smoke stays read-only (no new write steps there).

#### 2. Docs and roadmap

**Files**: `AGENTS.md`, `context/foundation/roadmap.md`

**Intent**: Record the new rules for future changes, and the answers S-04 gave.

**Contract**:

- **AGENTS.md**: under Hard rules, add a line saying attendance marks are one row per participant per day, written only through `set_attendance` for today, in the participant's current rotation workshop. The stored `room_id` is the "own workshop" for S-10. Under Testing, mention the attendance pgTAP file and the smoke coverage.
- **Roadmap S-04 Unknowns**:
  - The "no schedule entry" question: answered (listed nowhere; the admin dashboard warns).
  - The two-workshop caregivers question: answered (a switcher to any workshop).
- **Notes for S-05, S-06 and S-10:**
  - S-05 replaces polling with Realtime and adds the "u specjalisty" chip and "Wrócił".
  - S-06 relaxes the today-only rule for queued marks and keeps `send(mark)` as the queue seam.
  - S-10 is unblocked: it counts `status = 'present'` rows per participant per month, and every stored room is the own workshop by construction.

### Success Criteria:

#### Automated Verification:

- Smoke passes against a local server: `npm run smoke`
- Full CI set passes: `npm run lint`, `npx astro check`, `npm run build`, `npx supabase test db`

#### Manual Verification:

- After a smoke run, the local database holds no smoke participants or marks.
- The roadmap and AGENTS.md read correctly.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Database tests (pgTAP):

- The full rule matrix in Phase 1 §2: what each role may write, today only, the current-week room, archived participants, clearing, last write wins, restrict deletes, truncate refused, and `marked_by` set null on account deletion.

### Integration tests (smoke over HTTP):

- The caregiver's mark → read → clear → wrong room → bad input flow; the 401 for a signed-out user; the admin's access to `/workshop`; the redirect for an assigned caregiver; the picker for an unassigned one.

### Manual Testing Steps:

1. Set the week in `/admin/schedule` and sign in as a caregiver on a phone. Mark three participants (present, absent, present → cleared), reload, and check the states and the "od HH:MM" times.
2. Open the same workshop as the admin on desktop. Mark a fourth participant and watch the phone update within about 10 s.
3. Use the switcher to open another workshop and mark one participant there.
4. In devtools, set the network offline, tap, and see the revert and error. Restore it and tap again.
5. Remove a participant's group, then check the admin dashboard warning, and that the participant appears in no workshop.
6. Set the week's `set_at` to last week in Studio, then check the staff warning on the workshop screen.

## Performance Considerations

- **Polling** costs one small request per visible tab every 10 s: the participants of a single workshop (~8–12 rows) plus today's marks. It pauses while the tab is hidden, to spare the metered SIM connection.
- **Each poll** runs four parallel reads (room, rotation, participants, marks). That is fine at this scale. Today's marks are filtered by `day` (indexed).

## Migration Notes

- The change is additive: a new enum, function, table, trigger and RPC. No existing table or function changes, so the deployed code keeps working while CI pushes the migration before the deploy.
- `participants` and `rooms` gain restrict references, so deleting a participant or room with marks fails. The existing `23503` messages already explain that (archive instead).

## References

- Roadmap item: `context/foundation/roadmap.md` (S-04)
- PRD: `context/foundation/prd.md` (FR-008, FR-009, Business Logic, Access Control)
- Design: canvas "ŚDS Mszana Górna — aplikacja", board "Obecność" (`project/Obecnosc.dc.html`), https://claude.ai/artifact/EUmEa7EbPXX1XMqtAAVpPd
- Rotation model: `context/archive/2026-10-24-annual-schedule/plan.md`, `src/lib/rotation.ts`, `supabase/migrations/20261024213712_create_group_rotation.sql`
- Lessons: `context/foundation/lessons.md` (revoke and grant back, truncate test)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — attendance marks

#### Automated

- [x] 1.1 Migration applies cleanly on a fresh stack — 5d5f08d
- [x] 1.2 Database tests pass — 5d5f08d
- [x] 1.3 Existing smoke still passes — 5d5f08d

#### Manual

- [x] 1.4 Studio shows RLS with four policies and no TRUNCATE grant — 5d5f08d

### Phase 2: Server — service, API and middleware

#### Automated

- [x] 2.1 Lint passes — 344ba0c
- [x] 2.2 Type check passes — 344ba0c
- [x] 2.3 Build passes — 344ba0c
- [x] 2.4 Database tests still pass — 344ba0c

#### Manual

- [x] 2.5 Caregiver GET/POST round-trip on /api/attendance works — 344ba0c
- [x] 2.6 Signed-out calls return 401 JSON — 344ba0c

### Phase 3: Attendance screen

#### Automated

- [x] 3.1 Lint passes — 923ffeb
- [x] 3.2 Type check passes — 923ffeb
- [x] 3.3 Build passes — 923ffeb

#### Manual

- [x] 3.4 Caregiver marks present/absent/clear in one tap on a phone; ring and chips follow — 923ffeb
- [x] 3.5 A second browser sees marks within ~10 s; hidden tab stops polling — 923ffeb
- [x] 3.6 Offline tap reverts with an error; retry saves — 923ffeb
- [x] 3.7 Switcher opens another workshop and marks persist — 923ffeb
- [x] 3.8 Stale and unset week warnings and empty state show — 923ffeb
- [x] 3.9 Admin reaches attendance via picker and sees the no-workshop warning — 923ffeb
- [x] 3.10 Light and dark mode match the canvas board — 923ffeb

### Phase 4: Smoke and docs

#### Automated

- [x] 4.1 Smoke passes against a local server — b5923d9
- [x] 4.2 Full CI set passes — b5923d9

#### Manual

- [x] 4.3 No smoke participants or marks remain after a run — b5923d9
- [x] 4.4 Roadmap and AGENTS.md read correctly — b5923d9
