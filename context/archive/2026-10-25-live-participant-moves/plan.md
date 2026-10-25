# Live Participant Moves Implementation Plan

## Overview

This is roadmap item S-05 (`context/foundation/roadmap.md`), PRD US-01, FR-010, FR-011 and the 5 s sync requirement. A caregiver moves a participant to another room (a specialist, or another workshop) with two taps, and sends them back with one. Every online user sees the change within 5 seconds: in the workshop lists and in the all-participants overview.

Two things change the S-04 screens. Moves are stored as an append-only log, and the 10 s polling is replaced by Supabase Realtime used as a signal: an event triggers a refetch of the existing read model, with a slow poll as a safety net. `/participants` becomes the live "who is where" list (FR-011).

## Current State Analysis

- **No moves exist.** There is no table, endpoint or UI. `participants.home_room_id` is deprecated; where someone belongs is their group's cell in the current rotation week (`workshopFor()`, `src/lib/rotation.ts:56`).
- **S-04 left the hooks.** `AttendanceList` (`src/components/attendance/AttendanceList.tsx`) has the optimistic `send()` seam, the hero ring and chips, and pending-row merge logic. It polls through `useAttendancePolling` every 10 s. `GET /api/attendance` is the single read model used by both the SSR page and the poll (`src/lib/services/attendance.ts:40`).
- **Attendance marks stay in the own workshop.** The `check_attendance_mark` trigger refuses a mark in any room except the participant's group's workshop this week. A move must not change that: monthly totals (S-10) count "present in own workshop".
- **`/participants` is static SSR.** It lists active participants with "W tym tygodniu" (`src/pages/participants/index.astro:22`). It has no island and no live data.
- **Rooms and visibility.** Every user reads active rooms only; archived rooms are hidden from caregivers by RLS (`supabase/migrations/20261024120000_create_rooms_and_participants.sql`). Rooms are `workshop` or `specialist`.
- **No browser Supabase client.** `src/lib/supabase.ts` is the cookie-based SSR client; `SUPABASE_URL` and `SUPABASE_KEY` are server-only env secrets (`astro.config.mjs`). `supabase/config.toml` has `[realtime] enabled = true`, but no table is in the `supabase_realtime` publication.
- **CI excludes Realtime.** `.github/workflows/ci.yml:42` starts the stack with `-x … realtime …`.
- **UI building blocks.** `src/components/ui/` has only `button.tsx`; there is no sheet or dialog. The middleware has a `STAFF_API_ROUTES` list for JSON 401/403 (`src/middleware.ts:11`).
- **Smoke.** `scripts/smoke.mjs` is zero-dependency, builds a plan and a participant in `scheduleSteps`, and cleans up marks before participants. It has JSON support from S-04.

## Desired End State

- **Moving.** On each row of a workshop list and of the overview, "Przenieś" opens a sheet of all active rooms (specialists first, 44 px targets). One tap on a room saves the move with no reload. A participant who is away shows "Wrócił"; one tap brings them back to the plan.
- **Workshop list (`/workshop/<id>`).** A participant moved elsewhere stays in their workshop's list, greyed, with the chip "u specjalisty · Psycholog" (or "w: Kulinarna" for a workshop) and "Wrócił". They drop out of the present ring. The hero gets a third chip "{n} u specjalisty". People moved into this workshop appear in a read-only "Goście" section with "Wrócił"; they have no attendance buttons.
- **Overview (`/participants`).** An alphabetical list with a live "Teraz: <room>" per participant ("Nieobecny dziś" when marked absent, "—" with no location). Chips on top show each room's count and filter the list. Rows have the same "Przenieś" / "Wrócił" actions.
- **Live.** A move or mark made on one device shows on every other online device within 5 s (Realtime signal plus refetch). A dropped socket falls back to a 30 s poll and a refetch on reconnect. If nothing has synced for 60 s, the screen says "Brak połączenia — dane mogą być nieaktualne".
- **Database rules.** The database refuses a move: for any day other than today, with another user's `moved_by`, for an archived participant, to an archived room. Moves cannot be updated or deleted. pgTAP proves each refusal. The smoke test proves the HTTP flow and that a Realtime event arrives in under 5 s.

### Key Discoveries:

- **Pure helpers already exist.** `workshopFor()`, `isWeekStale()` and `facilityToday()` take plain data, so one pure `resolveLocation` can serve both read models (`src/lib/rotation.ts`).
- **The attendance read model is reusable.** Extending `getWorkshopAttendance` with away rows and visitors keeps the page and the refetch identical, as in S-04 (`src/lib/services/attendance.ts:40`).
- **Integrity checks use keyed `check_violation`.** The new trigger follows `check_attendance_mark` and the `failure()` mapping (`supabase/migrations/20261025140000_create_attendance_marks.sql:60`, `src/lib/services/result.ts:17`).
- **Grants.** Revoke all from `anon` and `authenticated`, grant back only what the policies cover, assert `truncate` fails in pgTAP (`context/foundation/lessons.md`). The log has no update or delete grant at all.
- **Hooks go in `src/components/hooks/`**, classes merge with `cn()`, no Next.js directives (AGENTS.md).

## What We're NOT Doing

- **Offline queue.** Moves made offline are not queued; a failed tap reverts with an error as in S-04. S-06 puts the queue behind the island's `send()`. Moves are for the server's today only.
- **Moves of past days, move history screens or reports.** The log is stored, but no screen shows it.
- **Moving between days.** A move never carries over midnight (Warsaw); each day starts from the plan.
- **Attendance away from the own workshop.** Marks remain valid only in the participant's own workshop. A visitor cannot be marked in the workshop they visit.
- **Edits to the rotation plan, specialists' schedules or room management.**
- **A grouped "all rooms" board.** The overview is the live list with room chips; a board can be added later.
- **Realtime payloads applied to state.** Events are only a signal to refetch.
- **Notifications, sounds or push** when someone is moved.
- **Changes to `participants.home_room_id`** (deprecated; do not read or write it).

## Implementation Approach

1. **Data first.** `participant_moves` is an append-only log: one row per move or return, with a nullable room (`null` = back to the plan). A participant's location today is their newest row (highest `id`) for today; with none, the plan. The table is in the Realtime publication together with `attendance_marks`.
2. **One pure rule.** `src/lib/location.ts` resolves a participant's location from the plan, the week, today's moves, the active rooms and today's mark. Both read models call it, so the workshop list and the overview never disagree.
3. **Two read models.** `getWorkshopAttendance` gains away rows, visitors and the room list. A new `getLocations` serves the overview. Both are exposed as `GET` endpoints for refetching, next to `POST /api/moves`.
4. **Realtime as a signal.** One hook, `useLiveSync`, subscribes to changes on both tables, refetches on any event, polls every 30 s as a safety net, refetches when the tab returns and on reconnect, and reports staleness. It replaces `useAttendancePolling`.
5. **UI.** A shared `MovePicker` sheet and a shared `MoveActions` row control are used by `AttendanceList` and a new `LocationList` island on `/participants`.

## Critical Implementation Details

**One precedence rule, in one place.** For display and counts: absent mark beats away beats present beats unmarked. A participant marked absent is not in any room: the overview shows "Nieobecny dziś", the workshop shows them as absent, and a move recorded for them is kept but hidden until the mark changes. The UI hides "Przenieś" on absent rows. "Away" means the newest move today names a room that is neither null nor the participant's own workshop this week; a move to their own workshop counts as being at home. A move to a room that is no longer in the active room list (archived later) is ignored, so the reader falls back to the plan.

**Session tokens and Realtime.** The browser client reads the same auth cookies as the server, so it must never refresh the session on its own: two refreshers rotate the one refresh token and sign the user out. Create it with `autoRefreshToken: false` and `persistSession: false`. The server middleware already refreshes the cookies on every fetch. After each successful poll or refetch, read the session from the cookies and push its access token with `realtime.setAuth(...)`; otherwise the socket is dropped when the first token expires (one hour). The URL and key reach the island as props from the SSR page (`astro:env/server` is read at runtime on the Worker); no env schema change.

**Echo of own writes.** The writer also receives the Realtime event. The existing pending-row guard (`pendingRef` and `lastWriteAt` in `AttendanceList`) must keep covering moves, so the refetch triggered by one's own tap does not overwrite the row before the POST returns. Debounce event-triggered refetches by about 150 ms so a burst becomes one request.

**CI needs Realtime.** The CI step that starts Supabase must stop excluding `realtime`, or the smoke Realtime check cannot connect.

**Migration order.** The migration only adds objects (a table, a trigger, policies, and two tables added to the publication), so the currently deployed code is unaffected while CI pushes it first.

## Phase 1: Database — participant moves

### Overview

This phase adds the move log, its rules and RLS, and puts both live tables in the Realtime publication. It adds objects only.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/20261025160000_create_participant_moves.sql`

**Intent**: Store every move and return of a participant, writable by any staff member for today only and as themselves, never changed afterwards. Follow the header-comment style of the earlier migrations: what the object is, who reads and writes it, and the message keys.

**Contract**:

- **Table `public.participant_moves`:**
  - `id bigint generated always as identity primary key`;
  - `participant_id uuid not null references participants(id) on delete restrict`;
  - `room_id uuid references rooms(id) on delete restrict`, where null means "back to the plan";
  - `day date not null default public.facility_today()`;
  - `moved_by uuid default auth.uid() references profiles(id) on delete set null`;
  - `moved_at timestamptz not null default now()`;
  - indexes on `(day, participant_id, id)`, `room_id` and `moved_by`.
- **Trigger `check_participant_move()`** (`security definer`, `set search_path = ''`, before insert), raising `check_violation` with these keys:
  - `move_participant_archived` when the participant is archived;
  - `move_room_archived` when `room_id` is not null and the room is archived.

  Execute is revoked from `public`, `anon` and `authenticated`.
- **RLS**, enabled, for `authenticated` (admin and caregivers alike):
  - select: `using (true)`;
  - insert: `with check (day = (select public.facility_today()) and moved_by = (select auth.uid()))`;
  - **no** update or delete policy.
- **Grants**: `revoke all … from anon, authenticated`, then `grant select, insert` to `authenticated`. Nothing else, so update, delete and truncate are refused.
- **Publication**: add `public.participant_moves` and `public.attendance_marks` to `supabase_realtime`. Guard with a check that the publication exists and the table is not already a member, so the migration re-runs cleanly and works where Realtime is not provisioned.

No RPC is needed: the API does a single insert and reads back `moved_at`.

#### 2. Database tests

**File**: `supabase/tests/database/moves_rls.test.sql`

**Intent**: Prove the rules in the setup style of `attendance_rls.test.sql`: demote any local admin, start from a known plan, roll back at the end.

**Contract**: The tests cover:

- **Writes that succeed:**
  - a caregiver moves a participant to a specialist room; the row holds `moved_by`, the room and today;
  - a caregiver moves to another workshop;
  - a return (null room);
  - the admin moves too;
  - a participant without a group can be moved;
  - two moves of one participant keep both rows, the second with the higher `id`.
- **Refusals with a message key:**
  - an archived participant, giving `move_participant_archived`;
  - an archived room, giving `move_room_archived`.
- **Refusals by RLS (42501):**
  - an insert for yesterday;
  - an insert with another user's `moved_by`;
  - an update of a row;
  - a delete of a row.
- **Reads and grants:**
  - caregivers read all moves;
  - `anon` reads nothing;
  - `truncate` is refused for `authenticated` (42501).
- **Restrict deletes:** deleting a participant or room that has a move fails with 23503.
- **Deleting a profile's auth user** sets `moved_by` to null and keeps the row.
- **Publication:** `pg_publication_tables` lists `participant_moves` and `attendance_marks` for `supabase_realtime`.

### Success Criteria:

#### Automated Verification:

- Migration applies cleanly on a fresh stack: `npx supabase db reset`
- Database tests pass: `npx supabase test db`
- Existing smoke still passes: `npm run smoke`

#### Manual Verification:

- In Supabase Studio, `participant_moves` shows RLS enabled with two policies, select and insert grants only, and the table listed under Realtime.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Server — location rule, services and API

### Overview

This phase adds the pure location rule, the move write, the extended workshop read model, the overview read model, the JSON endpoints and their access rules. No UI yet.

### Changes Required:

#### 1. Types

**File**: `src/types.ts`

**Intent**: Shared shapes for moves, away rows, visitors and the overview.

**Contract**:

- `ParticipantMove { roomId: string | null; movedAt: string }`.
- `AwayInfo { roomId; roomName; roomKind; movedAt }`.
- `WorkshopParticipant` gains `away: AwayInfo | null`.
- `WorkshopVisitor { id; firstName; lastName; groupName; movedAt }`.
- `WorkshopAttendance` gains `visitors: WorkshopVisitor[]` and `rooms: { id; name; kind }[]` (active rooms, specialists first then workshops, each by Polish name, for the picker).
- `ParticipantLocation { roomId: string | null; roomName: string | null; roomKind: RoomKind | null; moved: boolean; movedAt: string | null }`.
- `LocationEntry { id; firstName; lastName; groupName; status: AttendanceStatus | null; location: ParticipantLocation }`.
- `LiveLocations { week: number | null; weekStale: boolean; rooms: { id; name; kind }[]; participants: LocationEntry[] }`.

#### 2. Location rule

**File**: `src/lib/location.ts`

**Intent**: The one pure function both read models use to decide where a participant is today, so the list and the overview cannot disagree.

**Contract**: `resolveLocation({ rotation, week, participant, movesToday, activeRooms, mark })` returns a `ParticipantLocation` plus a derived `state` of `"absent" | "away" | "present" | "unmarked"` by the precedence rule in Critical Implementation Details. The newest move is the one with the highest `id`. Moves to rooms outside `activeRooms` are ignored. A move to the participant's own workshop is not away. With no week set or no group and no move, the location is empty. Counterexamples decided in this plan (simultaneous moves keep both, newest wins; yesterday's moves are never read; absent beats away) have named cases in the tests below.

#### 3. Validation

**File**: `src/lib/schemas/moves.ts`

**Intent**: zod schema for the move endpoint.

**Contract**: `moveSchema`: `{ participantId: z.uuid(), roomId: z.uuid().nullable() }`.

#### 4. Moves service and read models

**Files**: `src/lib/services/moves.ts`, `src/lib/services/attendance.ts`

**Intent**: Write a move, extend the workshop screen's read model with away rows, visitors and rooms, and add the overview read model.

**Contract**:

- `moveParticipant(supabase, input): Promise<ServiceResult<ParticipantMove>>` inserts one row and returns the new `moved_at`. It maps `move_participant_archived` to "Ten uczestnik jest zarchiwizowany." and `move_room_archived` to "Ta pracownia lub ten pokój jest zarchiwizowany — odśwież listę."; `23503` maps to "Nie znaleziono uczestnika albo pokoju." Everything else goes through `failure()`.
- Like `markErrorStatus` in the attendance service, export a status lookup: archived participant or room 422, missing 404, anything else 500.
- `getWorkshopAttendance` additionally reads today's moves and, with `resolveLocation`, fills each participant's `away`, the `visitors` list and `rooms`. Counting is left to the island.
- `getLocations(supabase): Promise<ServiceResult<LiveLocations>>` reads, in parallel, active rooms, active participants, the rotation, today's marks and today's moves, and returns one `LocationEntry` per active participant sorted by Polish last name then first name.

#### 5. API endpoints

**Files**: `src/pages/api/moves.ts`, `src/pages/api/locations.ts`

**Intent**: JSON interface for the islands.

**Contract**:

- `POST /api/moves` takes `moveSchema` JSON and returns 200 `{ move: { roomId, movedAt } }`, 400 `{ error }` for invalid input, 404 / 422 / 500 as above, 503 when the database client is missing. Errors carry the Polish message from the service.
- `GET /api/locations` returns 200 with `LiveLocations`, 500 on read failure, 503 when the client is missing.
- `GET /api/attendance` already exists and now returns the extended shape.
- Uppercase exports, zod validation.

#### 6. Middleware

**File**: `src/middleware.ts`

**Intent**: Treat the new endpoints like `/api/attendance`.

**Contract**: Add `/api/moves` and `/api/locations` to `STAFF_API_ROUTES` (JSON 401 with no session, 403 with no role).

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`
- Database tests still pass: `npx supabase test db`

#### Manual Verification:

- Signed in as a caregiver, `POST /api/moves` with a specialist room returns `movedAt`; `GET /api/attendance?roomId=<home workshop>` then shows that participant with `away` set, and `GET /api/locations` shows the room as their location. A `POST` with `roomId: null` restores both.
- Signed out, the three calls return 401 JSON (not a redirect).

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Live sync

### Overview

This phase replaces the 10 s polling with Realtime as a signal, with no visible change to the screens except the staleness banner. It is the riskiest piece (the app's first socket), so it lands before the move UI.

### Changes Required:

#### 1. Realtime configuration

**File**: `src/lib/supabase.ts`

**Intent**: Give pages the URL and key to hand to an island.

**Contract**: Export a `getRealtimeConfig()` returning `{ url, key } | null` from the existing server env. Pages pass it to the islands as a prop.

#### 2. Live sync hook

**File**: `src/components/hooks/useLiveSync.ts` (replaces `useAttendancePolling.ts`)

**Intent**: Keep an island's data fresh from one URL, using Realtime as a signal and polling as the safety net.

**Contract**:

- `useLiveSync({ fetchUrl, realtime, onData, onUnauthorized })` returns `{ refresh, stale }`.
- **Subscription**: with a config, create one browser client (`@supabase/ssr` `createBrowserClient`, `autoRefreshToken: false`, `persistSession: false`) and subscribe one channel to `postgres_changes` (`event: "*"`, schema `public`) on `participant_moves` and `attendance_marks`. Any event schedules a debounced (about 150 ms) `refresh()`.
- **Safety net**: a 30 s poll while the tab is visible (10 s when there is no config or the channel is not subscribed), an immediate refresh when the tab becomes visible, and a refresh on every (re)subscribe.
- **Token**: after each successful refresh, read the session from the cookies and call `realtime.setAuth` with its access token.
- **Staleness**: `stale` becomes true when no refresh has succeeded for 60 s.
- Aborts the in-flight request on unmount; a 401 calls `onUnauthorized`.
- `onData(data, startedAt)` keeps the S-04 contract, so the island's stale-response guard still works.

#### 3. Convert the attendance island

**File**: `src/components/attendance/AttendanceList.tsx`, `src/pages/workshop/[roomId].astro`

**Intent**: Use the new hook with no behaviour change except live updates and the banner.

**Contract**: `AttendanceList` takes a `realtime` prop, calls `useLiveSync` with `/api/attendance?roomId=<id>`, and shows a `role="status"` line "Brak połączenia — dane mogą być nieaktualne" when `stale`. The pending-row and `lastWriteAt` guards remain. The page passes `getRealtimeConfig()`.

#### 4. CI

**File**: `.github/workflows/ci.yml`

**Intent**: Run Realtime in CI so the smoke check can connect.

**Contract**: Remove `realtime` from the `-x` list of the `supabase start` step.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`
- Existing smoke still passes: `npm run smoke`

#### Manual Verification:

- A mark made in one browser shows in a second browser on the same workshop within 5 s, with the network tab showing a WebSocket and no 10 s polling requests while it is connected.
- Stopping the stack's Realtime (or blocking the socket in devtools) falls back to the poll: the second browser still updates within about 30 s, and "Brak połączenia…" appears after 60 s with no successful refresh.
- With a short `jwt_expiry` set in `supabase/config.toml` (and the stack restarted), the second browser still receives events after the first token expires; the user is not signed out.
- Hiding the tab stops the requests, and returning refetches at once.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: Moving from the workshop list

### Overview

This phase adds the picker, the away row, "Wrócił", the visitors section and the new counts to `/workshop/<id>`.

### Changes Required:

#### 1. Sheet component

**File**: `src/components/ui/sheet.tsx`

**Intent**: A bottom sheet for the room picker.

**Contract**: Add the shadcn "new-york" `sheet` component with `npx shadcn@latest add sheet` (this adds the Radix dialog dependency).

#### 2. Move picker and actions

**Files**: `src/components/attendance/MovePicker.tsx`, `src/components/attendance/MoveActions.tsx`

**Intent**: One shared control for "Przenieś" and "Wrócił", reused by the overview.

**Contract**:

- `MovePicker`: props `rooms`, `current` room id (to mark it), `onPick(roomId)`; a sheet listing specialists first, then workshops; 44 px rows; the participant's name in the title.
- `MoveActions`: props `participant`, `away`, `rooms`, `onMove(participantId, roomId | null)`, `disabled`. Shows "Przenieś" (hidden when the participant is absent) or "Wrócił" (when away or a visitor), with `aria-label` including the name.
- Classes merged with `cn()`.

#### 3. Workshop island

**File**: `src/components/attendance/AttendanceList.tsx`

**Intent**: Away rows, new counts, visitors, and a `sendMove` beside `send`.

**Contract**:

- **Away row**: greyed, chip "u specjalisty · {room}" for a specialist room or "w: {room}" for a workshop, the attendance toggles disabled, and "Wrócił". Present away rows are excluded from the ring.
- **Hero**: ring = present and not away, over listed participants not away. Chips: "{n} nieobecnych", "{n} u specjalisty", "{n} do sprawdzenia", counted by the precedence rule: absent beats away beats present beats unmarked.
- **Visitors**: a "Goście · N" section below the list (only when there are any) with name, "od HH:MM" and "Wrócił"; no attendance buttons.
- **`sendMove(participantId, roomId | null)`**: applies the change optimistically, POSTs `/api/moves`, reverts on failure with the message in the `role="alert"` line, and on 404/422 triggers a refresh. It shares the pending-row guard with `send`, so the echo of the writer's own Realtime event does not undo the tap.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`

#### Manual Verification:

- On a phone-width viewport, moving a participant to the psychologist takes two taps, the row greys with the chip, the ring and chips follow, and "Wrócił" restores it in one tap.
- A second browser on the same workshop shows the move within 5 s, and a browser on the psychologist's side sees the visitor in "Goście" (when the psychologist is open as a workshop) or the participant in the overview.
- A participant marked absent has no "Przenieś".
- Moving into another workshop shows the participant under "Goście" there, without attendance buttons; marking them in their own workshop still works.
- Light and dark mode both match the canvas board look; targets are 44 px.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 5: Live overview

### Overview

This phase turns `/participants` into the live "who is where" list with room chips and the same move actions.

### Changes Required:

#### 1. Overview island

**File**: `src/components/attendance/LocationList.tsx`

**Intent**: The FR-011 list: every active participant and where they are now, live.

**Contract**:

- **Props**: `initial: LiveLocations`, `realtime`.
- Uses `useLiveSync` with `/api/locations`.
- **Chips**: one per room that currently has people (name and count; specialists too), plus "Wszyscy". A chip filters the list; the choice persists across refreshes.
- **Row**: initials avatar, name and group, a right-hand "Teraz: {room}" (with a "przeniesiony" marker and time when moved), "Nieobecny dziś" when absent, "—" when no location, and `MoveActions`. The name still links to `/participants/<id>`.
- `sendMove` as in the workshop island, with the same pending-row guard.
- The staleness banner from `useLiveSync`.

#### 2. Overview page

**File**: `src/pages/participants/index.astro`

**Intent**: Render the island from the same `getLocations` read model, keeping the header with the week label and the count.

**Contract**: Call `getLocations` and `getRotation`; pass `initial` and `getRealtimeConfig()` to `LocationList` (`client:load`); keep the load-error notice. The `WeekReminder` for staff is shown when the week is stale.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`

#### Manual Verification:

- As a caregiver and as the admin, `/participants` shows each participant's room now. A move made from a workshop list shows on the overview in another browser within 5 s, and a move or return made from the overview shows in the workshop list.
- The chips show the right counts and filter; a specialist room appears as a chip only while someone is there.
- An absent participant shows "Nieobecny dziś"; a participant with no group and no move shows "—" and can be moved.
- Signed-out, the page redirects to sign-in as before.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 6: Smoke and docs

### Overview

This phase adds HTTP and Realtime coverage and records the rules for later slices.

### Changes Required:

#### 1. Smoke test

**File**: `scripts/smoke.mjs`

**Intent**: Cover the move flow over HTTP, prove the 5 s bound with a real Realtime socket, and keep cleanup working now that moves restrict deletes.

**Contract**: In `scheduleSteps`, after the attendance steps (the participant is in `roomA`; `roomB` is another workshop; create one specialist room first and add it to the cleanup):

- `POST /api/moves` to the specialist room returns 200 with `movedAt`;
- `GET /api/attendance?roomId=<roomA>` shows the participant `away` there;
- `GET /api/locations` shows the specialist room as their location;
- a move to `roomB` makes the participant a visitor in `roomB`'s attendance;
- `POST` with a null room returns 200 and restores the plan location;
- an archived-room move and a malformed body return 422 and 400;
- signed out, `GET /api/locations` and `POST /api/moves` return 401;
- **Realtime**: sign in a caregiver and open a Realtime channel on `participant_moves` with `@supabase/supabase-js` (already a dependency); make a move through the API as the admin; assert that the event arrives in under 5 s. Update the script's header comment (the script is no longer dependency-free for this step).

Other changes:

- **Cleanup:** before deleting the participants, delete the smoke participants' `participant_moves` as well as their marks (service role). The specialist room is deleted with the other smoke rooms.
- The production read-only smoke stays read-only (no new steps there).

#### 2. Docs and roadmap

**Files**: `AGENTS.md`, `context/foundation/roadmap.md`

**Intent**: Record the new rules and the answers S-05 gave.

**Contract**:

- **AGENTS.md**: under Hard rules, add a line: where a participant is today is their newest row in the append-only `participant_moves` log (a null room means back to the plan), else their group's workshop; moves are written only by inserting for today, never changed. Update the "Where a participant belongs" line to say specialists are moves. Under Testing, mention `moves_rls.test.sql` and the smoke coverage including the Realtime check. Note that the live screens use Realtime as a signal and the CI stack must run it.
- **Roadmap S-05 Unknowns**: the "who moves a participant back" question is answered (anyone, from the workshop list or the overview). Add notes for S-06: the offline queue goes behind `send` and `sendMove`; conflicting offline moves are ordered by `id` (arrival at the server) unless S-06 decides otherwise, which needs a `device_moved_at` column then.

### Success Criteria:

#### Automated Verification:

- Smoke passes against a local server with Realtime running: `npm run smoke`
- Full CI set passes: `npm run lint`, `npx astro check`, `npm run build`, `npx supabase test db`

#### Manual Verification:

- After a smoke run, the local database holds no smoke participants, moves or marks.
- The roadmap and AGENTS.md read correctly.
- After the first production deploy, a move on one facility tablet shows on another over the facility network within 5 s (F-02 device check).

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Database tests (pgTAP):

- The rule matrix in Phase 1 §2: what each role may insert, today only, own `moved_by`, archived participant or room, no update or delete, truncate refused, restrict deletes, `moved_by` set null on account deletion, publication membership.

### Unit tests:

- No test runner exists yet, so `resolveLocation` is covered through the smoke steps and the manual list below. If a runner is added later, it is the first thing to cover.

### Integration tests (smoke over HTTP):

- The move → away → visitor → overview → return flow, error cases, the 401s, and a Realtime event arriving in under 5 s.

### Manual Testing Steps:

1. Open one workshop on a phone and on a desktop. Move a participant to a specialist on the phone; watch the desktop update within 5 s and the ring drop by one. Return them with "Wrócił".
2. On `/participants` as the admin, move a participant to another workshop; check the "Goście" section on that workshop and that their own workshop shows the chip.
3. Mark a participant absent and confirm "Przenieś" is gone and the overview says "Nieobecny dziś".
4. Block the WebSocket in devtools, then move someone from the other browser: the first browser updates on the 30 s poll; after 60 s of failures the banner shows.
5. Leave a tab open past the JWT expiry (short `jwt_expiry` locally) and check events keep arriving.
6. Archive a specialist room that someone was moved to today: they fall back to the plan location for all users.

## Performance Considerations

- **Events cause refetches.** Each move or mark makes every open client run one refetch (about four small reads for a workshop, five for the overview). With roughly ten devices that is ten requests per tap, debounced to about 150 ms; fine at this scale. The WebSocket also replaces the 10 s polling, which cuts steady traffic on the metered SIM.
- **The log grows slowly.** Roughly tens of rows per day; the day filter and the `(day, participant_id, id)` index keep reads constant.

## Migration Notes

- The change is additive: a table, a trigger, policies and two tables added to the publication. No existing table or function changes, so the deployed code keeps working while CI pushes the migration before the deploy.
- `participants` and `rooms` gain restrict references, so deleting a participant or room with moves fails. The existing `23503` messages already explain that (archive instead).
- Hosted Supabase has Realtime on by default; production needs no setting beyond the migration. The first production deploy should be checked on the facility tablets (F-02).

## Implementation Addendum

Deviations found in the implementation review, kept here so the plan matches the code:

- **Browser client session.** The Realtime client keeps `persistSession` on (turning it off makes supabase-js ignore the cookie session) and sets only `autoRefreshToken: false`. The server still does all refreshing; the client reads the cookie's access token and passes it to the socket after each refetch.
- **`LocationEntry.home`.** The overview entries carry the participant's own workshop, so "Wrócił" updates the row at once instead of waiting for the server.
- **Phone width.** "Przenieś" and "Wrócił" are icon-only below the `sm` breakpoint (accessible label kept) so the row fits.
- **Hidden tabs.** Realtime events do not trigger a refetch while the tab is hidden; the tab refetches when it becomes visible.
- **Unit tests.** Vitest was added (`npm test`, run in CI) with `src/lib/location.test.ts` covering the location rule, replacing the plan's "no runner" assumption.

## References

- Roadmap item: `context/foundation/roadmap.md` (S-05, S-06 notes)
- PRD: `context/foundation/prd.md` (US-01, FR-010, FR-011, NFR 5 s sync, Business Logic)
- Previous slice: `context/archive/2026-10-25-workshop-attendance/plan.md`, `src/components/attendance/AttendanceList.tsx`, `src/lib/services/attendance.ts`
- Rotation model: `src/lib/rotation.ts`, `supabase/migrations/20261024213712_create_group_rotation.sql`
- Lessons: `context/foundation/lessons.md` (revoke and grant back, truncate test)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — participant moves

#### Automated

- [x] 1.1 Migration applies cleanly on a fresh stack — a6dbcf0
- [x] 1.2 Database tests pass — a6dbcf0
- [x] 1.3 Existing smoke still passes — a6dbcf0

#### Manual

- [x] 1.4 Studio shows RLS with two policies, select and insert grants only, and Realtime on the table — a6dbcf0

### Phase 2: Server — location rule, services and API

#### Automated

- [x] 2.1 Lint passes — 924f217
- [x] 2.2 Type check passes — 924f217
- [x] 2.3 Build passes — 924f217
- [x] 2.4 Database tests still pass — 924f217

#### Manual

- [x] 2.5 Caregiver POST /api/moves and the attendance and locations GETs show and restore the move — 924f217
- [x] 2.6 Signed-out calls return 401 JSON — 924f217

### Phase 3: Live sync

#### Automated

- [x] 3.1 Lint passes — 4e2e763
- [x] 3.2 Type check passes — 4e2e763
- [x] 3.3 Build passes — 4e2e763
- [x] 3.4 Existing smoke still passes — 4e2e763

#### Manual

- [x] 3.5 A mark shows in a second browser within 5 s over a WebSocket with no 10 s polling — 4e2e763
- [x] 3.6 Blocking the socket falls back to the 30 s poll and the stale banner appears after 60 s — 4e2e763
- [x] 3.7 Events keep arriving after the first JWT expires and the user stays signed in — 4e2e763
- [x] 3.8 A hidden tab stops requests and returning refetches at once — 4e2e763

### Phase 4: Moving from the workshop list

#### Automated

- [x] 4.1 Lint passes — f64b586
- [x] 4.2 Type check passes — f64b586
- [x] 4.3 Build passes — f64b586

#### Manual

- [x] 4.4 A move takes two taps, the row greys with the chip and the counts follow; Wrócił restores it in one tap — f64b586
- [x] 4.5 A second browser sees the move within 5 s — f64b586
- [x] 4.6 An absent participant has no Przenieś — f64b586
- [x] 4.7 Moving into another workshop shows a read-only visitor there and own-workshop marking still works — f64b586
- [x] 4.8 Light and dark mode match the canvas board with 44 px targets — f64b586

### Phase 5: Live overview

#### Automated

- [x] 5.1 Lint passes — 942fc2a
- [x] 5.2 Type check passes — 942fc2a
- [x] 5.3 Build passes — 942fc2a

#### Manual

- [x] 5.4 The overview shows each participant's room now for caregiver and admin, in sync with the workshop lists within 5 s — 942fc2a
- [x] 5.5 Room chips show right counts and filter the list — 942fc2a
- [x] 5.6 Absent and no-location rows show the right text and a group-less participant can be moved — 942fc2a

### Phase 6: Smoke and docs

#### Automated

- [x] 6.1 Smoke passes against a local server with Realtime running — 6fb3da6
- [x] 6.2 Full CI set passes — 6fb3da6

#### Manual

- [x] 6.3 No smoke participants, moves or marks remain after a run — 6fb3da6
- [x] 6.4 Roadmap and AGENTS.md read correctly — 6fb3da6
- [x] 6.5 After the production deploy a move on one facility tablet shows on another within 5 s — 6fb3da6
