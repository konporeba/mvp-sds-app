# Annual Schedule (Group Rotation) Implementation Plan

## Overview

This is roadmap item S-03 (FR-007, FR-018). ŚDS Mszana Górna plans its year as a rotation. Participants belong to groups (I A … III B), and each week every group spends the whole week in one workshop. Over a cycle of six weeks each group visits every workshop once (`schedule.docx`, "Tygodniowy plan zajęć terapeuty w ŚDS w Mszanie Górnej w 2026 roku"). Physiotherapy and psychology run daily by appointment and are not part of the plan.

This change lets Natalia manage the groups and the rotation grid, assign each participant to a group, and set which week of the rotation it is. Every user can open a participant and see their group's rotation. S-04 then reads "this week's workshop for this participant's group" as the starting location of the day.

## Current State Analysis

- `rooms` (workshop or specialist, archivable) and `participants` (names plus an optional `home_room_id`) come from S-01 (`supabase/migrations/20261024120000_create_rooms_and_participants.sql`). Participant dates live in the admin-only `participant_deadlines`.
- The home workshop is wired into the database, the code and the tests:
  - **Database:**
    - `check_participant_home_room()` requires an active workshop as a participant's home.
    - `check_room_in_use()` blocks archiving or re-kinding a room that is an active participant's home (`room_archive_in_use`, `room_kind_in_use`). S-02 added `room_kind_assigned` to it (`supabase/migrations/20261024154416_add_caregiver_profile_fields.sql:81-106`).
    - `save_participant(p_id, p_first_name, p_last_name, p_home_room_id, …deadlines)` saves a participant and its deadlines in one transaction. The running code calls it with these exact parameters.
  - **App:**
    - the participant schema and form (`homeRoomId`, `src/lib/schemas/participants.ts:18`, `src/components/admin/ParticipantForm.tsx:89`);
    - `src/types.ts:53-54`;
    - both admin participant lists;
    - the room messages (`src/lib/services/rooms.ts:11-12`).
  - **Tests:** six roster pgTAP tests (`supabase/tests/database/roster_rls.test.sql:215-244`) and one smoke step ("a home workshop in use cannot be archived").
- Caregivers have no participant pages. Their only page is `/workshop` (S-02), which shows the workshop name and a placeholder.
- Caregivers are assigned exactly one workshop (`profiles.workshop_room_id`, S-02). In the document, Karolina Stróżak and Beata Banasiak each run two workshops. S-03 doesn't change this; it is recorded for S-04.
- Patterns to follow:
  - **Admin CRUD:** a service and a zod schema per entity, API routes that redirect with a flash cookie, React forms with `useSubmitting` and `ServerError`.
  - **Database rules:** check triggers raise `check_violation` with a message key that `failure()` maps to Polish. Every new table gets `revoke all` and then grants matching its policies, and a pgTAP truncate check (`context/foundation/lessons.md`).
  - **Smoke:** data is created over HTTP and deleted in `finally`.

## Desired End State

- **Groups:** Natalia manages them at `/admin/groups` (add, rename, delete while unused) and picks one group per participant on the participant form, which no longer shows a home workshop. Participants without a group are listed as "Bez grupy".
- **The plan:** at `/admin/schedule` she sees the plan as the document shows it, with weeks I–VI as rows, the chosen workshops as columns and a group in each cell. She can:
  - pick and order the workshop columns;
  - add a week, or remove the last one;
  - save the grid.

  A group can't appear twice in one week. Empty cells are allowed, and every group without a workshop in a given week is listed as a warning.

- **The current week:** she sets it by hand. From the next Monday (Warsaw time) until she changes it again, the schedule page and her Pulpit show "Ustaw tydzień rotacji — nadal tydzień III, ustawiony 12.10". The same reminder appears when no week is set.
- **Rooms in the plan:** a workshop used as a column can't be archived, turned into a specialist room or deleted; a Polish message says to remove it from the plan first. A participant's hidden home workshop no longer blocks anything.
- **For every user:**
  - `/participants` lists active participants with their group and this week's workshop.
  - `/participants/[id]` shows the group's rotation (each week's workshop, with the current week highlighted) and the note "Codziennie także zajęcia z fizjoterapeutą i psychologiem — według ich grafiku".
  - Caregivers get a "Uczestnicy" nav item, and the admin gets "Plan zajęć".
- **The roadmap:**
  - S-03's unknown is resolved: a group rotation with a hand-set week.
  - Open question 1 is answered: a participant's own workshop is their group's workshop that week.
  - S-04 gains the two-workshop caregiver question.

Verify: the CI checks, plus Natalia entering the real 2026 plan from `schedule.docx` locally and in production.

### Key Discoveries:

- **The schedule is per group, not per participant, and per week with no time of day** (`schedule.docx`). Each group appears once per week row and once per workshop column. Specialists are "według ich dziennika", so they belong to S-05 as moves, not to the plan.
- **`save_participant`'s signature can't change.** CI pushes migrations before the code, so the running code would call a function that no longer exists. A new `save_participant_with_group` sits next to it; the old function and `home_room_id` are dropped in a later cleanup change.
- **Swapping two groups in one week temporarily breaks a unique constraint.** The `(week, group)` uniqueness would fail if cells were written one at a time. The grid is therefore saved by one RPC that replaces all cells in a single statement sequence inside one transaction.
- **The Worker runs in UTC.** "Has the week been set since this Monday?" has to be computed against Monday 00:00 in Europe/Warsaw. Otherwise the reminder flips at 01:00 or 02:00 local time on Monday, and a value set late on a Sunday counts as this week's.
- **Nothing needs past plans.** S-04 needs only today's workshop. If attendance records the room it was marked in (S-04's job), S-10 doesn't need past plans either. That makes "one plan, edited in place" safe.

## What We're NOT Doing

- Specialist sessions (physiotherapy, psychology) or any time-of-day entries. Specialists are moves in S-05.
- Computing the week from dates, skipping closed weeks, dated exceptions or versioned plans. The week is set by hand, and a closure simply means Natalia doesn't move it on.
- Showing or editing previous years' plans.
- Moving the week on automatically, or a one-tap "next week" button. There is a reminder only.
- Showing participants inside `/workshop`, attendance or counts (S-04). Locations and moves (S-05).
- Multiple workshops per caregiver. This goes on the roadmap for S-04.
- Dropping `participants.home_room_id` or the old `save_participant` (a later cleanup change), or migrating existing home workshops into groups.
- Showing staff names (the therapists in the document) anywhere in the app.
- Committing `schedule.docx`. It names real staff and stays out of the repository.

## Implementation Approach

The work goes bottom-up in five phases. Phase 1 adds the tables, rules and RPCs. The migration only adds things, apart from one rule it relaxes: a home workshop no longer blocks archiving a room. That is safe for the running code, which never relies on the block. Phase 2 adds the server layer and pure rotation helpers. Phase 3 builds the admin screens and swaps the participant form to groups. Phase 4 adds the read pages for everyone. Phase 5 covers smoke, docs and the roadmap.

All writes go through the admin's own RLS client. The three multi-row writes are `security invoker` RPCs, so RLS still applies inside them: the participant with its group and deadlines, the full grid, and the column list. There is no service-role use.

## Critical Implementation Details

**The grid is saved as a whole.** `save_rotation_grid(p_cells jsonb)` deletes every cell and inserts the submitted ones in one transaction, so swapping groups never trips the unique `(week, group_id)` constraint halfway through. The API route also validates "a group at most once per week" with zod before calling it, so the message names the week. The database constraint (23505) is the backstop.

**Week rows stay contiguous.** Weeks are numbered 1…N with no gaps: a new week must be N+1, and only week N can be removed. Removing a week deletes its cells (cascade) and, if it was the current week, clears `rotation_state.current_week` (`on delete set null`). That turns on the "set the week" reminder.

**Stale-week rule.** The week counts as stale when `current_week` is null, or when `set_at` falls before Monday 00:00 of the current week in Europe/Warsaw. Compute the Warsaw calendar date with `Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" })`; that format yields `YYYY-MM-DD`. Derive Monday from the weekday, then compare dates, not instants. A value set on Saturday or Sunday therefore counts as stale from Monday.

## Phase 1: Database — groups, rotation and rules

### Overview

Store groups, participants' groups, the rotation's weeks, columns and cells, and the hand-set current week, with RLS that lets everyone read and only the admin write.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/<YYYYMMDDHHmmss>_create_group_rotation.sql`

**Intent**: Model the rotation and its rules without breaking the running code.

**Contract**:

- **`participant_groups`:** `id uuid pk`, `name text` (trimmed, 1–20 characters), `created_at`, and a unique index on `lower(name)`.
- **`participants`:** gains `group_id uuid references participant_groups on delete restrict` (nullable), with an index.
- **`rotation_weeks`:** `number smallint primary key check (number between 1 and 12)`, seeded with 1–6.
  - Trigger `check_rotation_week()`:
    - an insert must be `max + 1`, otherwise it raises `rotation_week_not_next`;
    - a delete must target the current maximum, otherwise it raises `rotation_week_not_last`.
- **`rotation_workshops`:** the plan's columns. `room_id uuid primary key references rooms on delete restrict`, `position smallint not null`.
  - Trigger `check_rotation_workshop()` (security definer): the room must be an active workshop, otherwise it raises `rotation_room_not_workshop` or `rotation_room_archived`.
- **`rotation_slots`:**
  - `week smallint references rotation_weeks on delete cascade`;
  - `room_id uuid references rotation_workshops on delete cascade`;
  - `group_id uuid not null references participant_groups on delete restrict`;
  - primary key `(week, room_id)` and `unique (week, group_id)`.
- **`rotation_state`:** a single row (`id boolean primary key default true check (id)`), with `current_week smallint references rotation_weeks on delete set null` and `set_at timestamptz`. Seeded with one row whose week is null.
- **`check_room_in_use()`**, replaced with `create or replace`:
  - the home-workshop branch is removed;
  - `room_kind_assigned` is kept;
  - a room in `rotation_workshops` that is re-kinded raises `room_kind_in_rotation`, and one being archived raises `room_archive_in_rotation`.
  - Deleting such a room already fails on the foreign key (23503).
- **RPCs** (all `security invoker`, `set search_path = ''`, EXECUTE for `authenticated` only):
  - `save_participant_with_group(p_id, p_first_name, p_last_name, p_group_id, p_decision_kind, p_decision_start, p_decision_end, p_plan_evaluation_due) returns uuid`. Same behaviour as `save_participant`, but it writes `group_id` and never touches `home_room_id`.
  - `save_rotation_grid(p_cells jsonb)`, where `p_cells` is `[{week, room_id, group_id}]`. It replaces every cell.
  - `set_rotation_workshops(p_room_ids uuid[])`. It deletes columns not in the list (their cells cascade), inserts new ones, and sets `position` from the array order.
  - `set_rotation_week(p_week smallint)`. It sets `current_week` and `set_at = now()`.
- **RLS and grants:**
  - Every new table: a `select` policy for `authenticated`, and per-operation admin policies using `(select public.is_admin())`.
  - `revoke all` from `anon` and `authenticated`, then grant back only the operations that have policies. `rotation_state` gets select and update only.
  - No truncate anywhere.
- **Header comment:** explains the model (groups rotate through workshop columns, one row per week, the week set by hand) and that `home_room_id` is deprecated.

#### 2. pgTAP tests

**Files**: `supabase/tests/database/rotation_rls.test.sql` (new), `supabase/tests/database/roster_rls.test.sql` (update)

**Intent**: Lock in the access rules and the rotation's invariants.

**Contract**: The new file asserts:

- RLS is enabled on all five tables.
- A caregiver:
  - reads groups, weeks, columns, cells and state;
  - can't write to any of them (42501, or 0 rows where a grant exists);
  - can't truncate any of them (42501);
  - can't call the RPCs to any effect.
- The admin can create and rename groups, set the columns, save the grid and set the week.
- The same group twice in one week fails with 23505, through both a direct insert and `save_rotation_grid`. Swapping two groups within one week through `save_rotation_grid` succeeds.
- Columns: a specialist room and an archived workshop are rejected with their message keys. Archiving or re-kinding a room that is a column raises `room_archive_in_rotation` or `room_kind_in_rotation`, and deleting it fails with 23503.
- Weeks:
  - adding week 8 when the last is 6 raises `rotation_week_not_next`;
  - deleting week 3 of 6 raises `rotation_week_not_last`;
  - deleting week 6 removes its cells, and clears `current_week` when it was 6.
- `set_rotation_workshops` without a column removes that column's cells.
- Deleting a group used by a participant or a cell fails with 23503.
- `save_participant_with_group` sets `group_id` and leaves `home_room_id` untouched.

In `roster_rls.test.sql`, the two tests that expect a home workshop to block archiving and re-kinding now expect the archive and the re-kind to succeed.

### Success Criteria:

#### Automated Verification:

- Migration applies cleanly on a fresh stack: `npx supabase db reset`
- Database tests pass: `npx supabase test db`
- Existing smoke still passes against the unchanged app, except the one home-workshop archive step, which is replaced in Phase 5: `npm run smoke`

#### Manual Verification:

- In Studio, the new tables exist with weeks 1–6 and one `rotation_state` row, and existing participants are unchanged

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual check before Phase 2.

---

## Phase 2: Server — types, schemas, services, rotation helpers

### Overview

The typed server layer the pages and routes use, plus pure helpers for the week label and the reminder.

### Changes Required:

#### 1. Types

**File**: `src/types.ts`

**Intent**: Shared shapes for groups and the rotation.

**Contract**:

- `ParticipantGroup { id, name }`.
- `Rotation { weeks: number[]; workshops: { roomId, name }[]; cells: { week, roomId, groupId }[]; currentWeek: number | null; setAt: string | null }`.
- `Participant` gains `groupId` and `groupName`. `homeRoomId` and `homeRoomName` are removed; nothing reads them any more.

#### 2. Pure helpers

**File**: `src/lib/rotation.ts` (new)

**Intent**: Logic that both pages and tests can rely on, with no I/O.

**Contract**:

- `romanWeek(n: number): string` returns I–XII.
- `workshopFor(rotation, groupId, week): { roomId, name } | null`.
- `groupsWithoutWorkshop(rotation, groups, week): ParticipantGroup[]`.
- `isWeekStale(rotation, now: Date): boolean`, following the rule in "Critical Implementation Details" (Europe/Warsaw Monday 00:00; stale when no week is set).
- `formatSetDate(setAt): string` returns `dd.MM` in Warsaw time, for the reminder text.

#### 3. Schemas

**Files**: `src/lib/schemas/participants.ts` (update), `src/lib/schemas/rotation.ts` (new)

**Intent**: The same zod validation in the browser and on the server.

**Contract**:

- `participantSchema`: `homeRoomId` is replaced by `groupId` (an empty string or a uuid, with the message "Wybierz grupę z listy"), and the form helpers follow suit.
- `groupSchema`: `name` trimmed, 1–20 characters, with the message "Podaj nazwę grupy".
- `gridSchema`: an array of `{ week: 1–12, roomId: uuid, groupId: uuid }` with a refinement that each `(week, groupId)` appears once. Its message is "Grupa {name} ma już pracownię w tygodniu {roman}", using names the route supplies.
- `workshopsSchema`: a non-empty array of distinct uuids.
- `weekSchema`: an integer from 1 to 12.

#### 4. Services

**Files**: `src/lib/services/groups.ts`, `src/lib/services/rotation.ts` (new), `src/lib/services/participants.ts`, `src/lib/services/rooms.ts` (update)

**Intent**: Every query and RPC call in one place, with the errors mapped to Polish.

**Contract**:

- **`groups.ts`:** `listGroups` (sorted with `Intl.Collator("pl", { numeric: true })`), `createGroup`, `renameGroup`, `deleteGroup`.
  - 23505 → "Grupa o tej nazwie już istnieje."
  - 23503 on delete → "Nie można usunąć — grupa ma uczestników albo jest w planie zajęć."
- **`rotation.ts`:** `getRotation`, `saveGrid`, `setWorkshops`, `addWeek`, `removeLastWeek`, `setCurrentWeek`. Error map:
  - `rotation_room_not_workshop`, `rotation_room_archived`, `rotation_week_not_next`, `rotation_week_not_last`;
  - 23505 → "Grupa może mieć tylko jedną pracownię w tygodniu."
- **`participants.ts`:** reads `group_id` and `group:participant_groups(name)`; `saveParticipant` calls `save_participant_with_group`; the home-room error messages are removed, and a 23503 means "Wybrana grupa nie istnieje."
- **`rooms.ts`:**
  - adds `room_archive_in_rotation` → "Ta pracownia jest w planie zajęć. Najpierw usuń ją z planu.";
  - adds `room_kind_in_rotation` → "Ta pracownia jest w planie zajęć, więc nie może zostać pokojem specjalisty.";
  - the home-workshop messages go.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx astro check`
- Build passes: `npm run build`

#### Manual Verification:

- A temporary page (or a REPL against the helpers) shows `isWeekStale` is false right after setting the week, and true for a `set_at` on the previous Sunday at 23:30 Warsaw time

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual check before Phase 3.

---

## Phase 3: Admin screens — groups, plan, participant group

### Overview

Natalia can manage groups, edit the plan and set the week, and assign groups to participants.

### Changes Required:

#### 1. Groups

**Files**: `src/pages/admin/groups/index.astro`, `src/pages/api/admin/groups/index.ts` (POST create), `src/pages/api/admin/groups/[id].ts` (POST rename), `src/pages/api/admin/groups/[id]/delete.ts`

**Intent**: A small single-page manager, because a group is only a name.

**Contract**: A list of groups with their participant counts; an add form; an inline rename form and a delete button per row. Routes follow the rooms pattern: zod, flash plus redirect to `/admin/groups`, and `idSchema` returning 404 for a malformed id.

#### 2. Plan editor

**Files**: `src/pages/admin/schedule.astro`, `src/components/admin/RotationGrid.tsx`, `src/components/admin/RotationWorkshops.tsx`, and `src/pages/api/admin/schedule/{grid,workshops,week,weeks-add,weeks-remove}.ts`

**Intent**: Edit the plan the way the document reads, and keep the current week visible.

**Contract**:

- **"Bieżący tydzień":** a select of the existing weeks (I…N) and a save button. When the week is stale, a warning shows "Ustaw tydzień rotacji — nadal tydzień III, ustawiony 12.10", or "Tydzień rotacji nie jest ustawiony" when none is set.
- **`RotationGrid`:**
  - Weeks are rows and the columns follow `position`. Each cell is a select of the groups plus "—".
  - Picking a group twice in a row highlights both cells before submit.
  - Below the grid, a warning lists each week's groups without a workshop.
  - The grid scrolls horizontally inside its card at phone width.
  - Saving uses `SubmitButton` with `useSubmitting`, and the route calls `saveGrid`.
- **`RotationWorkshops`:**
  - checkboxes of the active workshops with up/down ordering, saved through `setWorkshops`;
  - removing a column that has cells asks for confirmation first ("Usunięcie pracowni wyczyści jej komórki w planie").
- **Weeks:** "Dodaj tydzień" appends N+1. "Usuń ostatni tydzień" removes N, after a confirmation when it has cells or is the current week.

#### 3. Participant form and lists

**Files**: `src/components/admin/ParticipantForm.tsx`, `src/pages/admin/participants/{index,new,[id]}.astro`

**Intent**: Groups replace the home workshop everywhere the admin edits participants.

**Contract**:

- The home-workshop select becomes "Grupa" (the groups list plus "Bez grupy").
- The lists show a "Grupa" column, with participants without a group marked "Bez grupy".
- The edit page links to `/participants/[id]` ("Zobacz plan zajęć").

#### 4. Navigation, admin home, Pulpit, room page

**Files**: `src/components/AppShell.astro`, `src/pages/admin/index.astro`, `src/pages/dashboard.astro`, `src/pages/admin/rooms/[id].astro`

**Intent**: Make the plan reachable and the reminder hard to miss.

**Contract**:

- The admin nav gets "Plan zajęć" → `/admin/schedule`.
- The admin home gets two new cards:
  - "Plan zajęć" (note: "Rotacja grup po pracowniach", count: the current week as a Roman numeral, or "—");
  - "Grupy" (count: the number of groups).
- The admin Pulpit shows the stale-week warning with a link to `/admin/schedule`.
- The room page's archive and delete texts mention the plan instead of home workshops.

### Success Criteria:

#### Automated Verification:

- Lint, type check and build pass: `npm run lint`, `npx astro check`, `npm run build`
- Database tests still pass: `npx supabase test db`

#### Manual Verification:

- Locally, entering the six groups and the six workshops, then the full 2026 grid from `schedule.docx`, saves and reloads exactly as in the document
- Picking the same group twice in one week is highlighted and rejected with the week named; swapping two groups in a week saves
- Setting the week to III clears the reminder. With `set_at` moved to before this Monday in Studio, the reminder shows on `/admin/schedule` and the Pulpit with the right date.
- Archiving a workshop that is a column is refused with the Polish message; after removing it from the plan, archiving works
- Removing week VI while it is current clears the current week and shows "Tydzień rotacji nie jest ustawiony"
- A participant saved with a group shows that group in the list; the form works at phone width and can't be submitted twice

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual checks before Phase 4.

---

## Phase 4: Participant schedule for every user

### Overview

Every signed-in user can list participants and open one to see their rotation (FR-018).

### Changes Required:

#### 1. Participants list

**Files**: `src/pages/participants/index.astro`, `src/middleware.ts`

**Intent**: The read-only list S-05's "who is where" overview will later grow from.

**Contract**:

- `/participants` is added to `PROTECTED_ROUTES`.
- The page lists active participants (Polish sort) with their group, or "Bez grupy", and this week's workshop.
  - When the participant's group has no workshop this week, the workshop shows as "—".
  - When no week is set, the workshop column shows "—" for everyone.
- The header shows "Tydzień III" when a week is set, or "Tydzień rotacji nie jest ustawiony".
- Each row links to `/participants/[id]`.

#### 2. Participant schedule page

**File**: `src/pages/participants/[id].astro`

**Intent**: "Open a participant and see their individual schedule."

**Contract**:

- The page shows the name and the group, then a list of weeks I…N with each week's workshop (or "—") and the current week highlighted ("Ten tydzień").
- Below it is the note "Codziennie także zajęcia z fizjoterapeutą i psychologiem — według ich grafiku".
- A participant without a group gets "Uczestnik nie ma przypisanej grupy — plan zajęć pojawi się po przypisaniu."
- A malformed or unknown id, or an archived participant (hidden by RLS), returns 404.
- No dates or deadlines are shown.

#### 3. Navigation

**File**: `src/components/AppShell.astro`

**Intent**: Caregivers can reach the list.

**Contract**: Caregivers get "Uczestnicy" → `/participants`, after "Pracownia". The admin keeps "Uczestnicy" → `/admin/participants` and reaches the read view from the edit page.

### Success Criteria:

#### Automated Verification:

- Lint, type check and build pass: `npm run lint`, `npx astro check`, `npm run build`
- Smoke passes: `npm run smoke`

#### Manual Verification:

- As a caregiver on a phone-width browser, `/participants` shows each participant's group and this week's workshop, and changing the week as admin changes it after a reload
- Opening a participant shows the six weeks with the right workshops and the current week highlighted; a participant without a group shows the message
- An anonymous visitor to `/participants` is sent to sign-in

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual checks before Phase 5.

---

## Phase 5: Smoke, docs and roadmap

### Overview

Prove the flow over HTTP in CI, and record the decisions.

### Changes Required:

#### 1. Smoke

**File**: `scripts/smoke.mjs`

**Intent**: Cover groups → plan → week → what a caregiver sees, without disturbing an existing local plan.

**Contract**:

- **`participantSteps`:** the participant gets a group instead of a home room. The "a home workshop in use cannot be archived" step becomes "a workshop in the plan cannot be archived".
- **New `scheduleSteps(admin, caregiver)`**, which runs in the admin block. It:
  - checks that `/admin/schedule` and `/admin/groups` render;
  - creates a group and a workshop over HTTP;
  - appends that workshop to the existing columns (reading the current ones first);
  - saves a grid that keeps the existing cells and puts the group in week 1 of the new column;
  - checks that a duplicate group in week 1 is rejected;
  - sets the week to 1;
  - creates a participant in the group;
  - checks that the caregiver's `/participants` and `/participants/[id]` render 200 and name the workshop;
  - checks that the caregiver gets 403 on `POST /api/admin/schedule/grid`.
- **Cleanup in `finally`, in this order:** participants, users, then the smoke column (its cells cascade), groups and rooms. The original `current_week` is restored through the service key. The smoke run never replaces the existing plan's columns or cells.

#### 2. Docs

**Files**: `README.md`, `AGENTS.md`

**Intent**: Make the model discoverable.

**Contract**:

- README: the auth routes table gets `/participants`, and a short "Plan zajęć" section explains groups, the grid, the hand-set week and its reminder.
- AGENTS.md "Hard rules" gains: "A participant's workshop for the day is their group's cell in the current rotation week (`rotation_state`); `participants.home_room_id` is deprecated: don't read or write it."

#### 3. Roadmap

**File**: `context/foundation/roadmap.md`

**Intent**: Record what was settled.

**Contract**:

- S-03's unknown is resolved: groups rotate weekly through workshop columns, per `schedule.docx`, and the week is set by hand.
- Open Roadmap Question 1 is answered: "own workshop" = the group's workshop in that week. It unblocks S-10 once S-04 records the room in which attendance is marked.
- S-04 gains the unknown "Caregivers who run two workshops (Karolina Stróżak, Beata Banasiak): which one does /workshop open?" and the note "the day's starting location = the group's workshop this week".
- S-05's unknown about specialists notes that their sessions are moves.

### Success Criteria:

#### Automated Verification:

- Full local CI set passes: `npm run lint`, `npx astro check`, `npm run build`, `npx supabase test db`
- Smoke passes locally, including the schedule steps: `npm run smoke`
- The PR's `ci` and `smoke` jobs pass on GitHub

#### Manual Verification:

- After deploy, Natalia (or the developer) enters the real groups, workshops and 2026 grid in production, sets the current week, and a caregiver sees the right workshop for a participant
- The local plan entered in Phase 3 is unchanged after a local smoke run

**Implementation Note**: After this phase's automated checks pass, pause for the human to confirm the manual checks.

---

## Testing Strategy

### Database tests (pgTAP):

- Access: caregivers only read. The admin writes through tables and RPCs. Truncate is denied on every new table.
- Invariants:
  - one workshop per group per week, and a swap succeeds;
  - columns are active workshops only;
  - a room that is a column can't be archived, re-kinded or deleted;
  - weeks stay contiguous; removing the last week cascades its cells and clears the current week;
  - a group in use can't be deleted.
- Changed rule: a home workshop no longer blocks archiving.

### Integration (smoke over HTTP):

- Admin: group, column, grid, duplicate rejected, week set, participant in group.
- Caregiver: list and schedule pages show the workshop; admin schedule routes return 403.

### Manual Testing Steps:

1. Enter the full 2026 plan from `schedule.docx` and compare it cell by cell with the document.
2. Swap two groups in one week; try a duplicate.
3. Leave the week set before this Monday and check the reminder on both pages; then set it.
4. Archive a workshop in the plan (refused), remove it from the plan, then archive it.
5. As a caregiver on a phone, open `/participants` and a participant's schedule.

## Migration Notes

- The migration adds tables, a column, triggers and RPCs, and replaces `check_room_in_use()`. The running code never reads the new objects. It still calls `save_participant`, which is unchanged, and it never depended on the home-workshop archive block, which is dropped.
- During the deploy window, the old code shows a generic message for the new room message keys. That is acceptable for the few seconds between migration and Worker deploy.
- Production starts with weeks 1–6, no groups, no columns and no current week. Natalia enters the plan after the deploy; until then every participant is "Bez grupy" and the reminder shows.
- Rollback: `wrangler rollback` restores the previous Worker. The new tables are harmless to it, and archiving a room that is a home workshop simply becomes possible.
- A follow-up cleanup change drops `participants.home_room_id`, `check_participant_home_room()` and the old `save_participant`.

## References

- Source plan: `schedule.docx` (untracked; "Tygodniowy plan zajęć terapeuty w ŚDS w Mszanie Górnej w 2026 roku")
- Roadmap: `context/foundation/roadmap.md` (S-03, S-04, S-05, S-10, Open Roadmap Question 1)
- PRD: `context/foundation/prd.md` FR-007, FR-018, Business Logic
- Room rules and the `save_participant` RPC: `supabase/migrations/20261024120000_create_rooms_and_participants.sql:60-176`; `check_room_in_use()` as of S-02: `supabase/migrations/20261024154416_add_caregiver_profile_fields.sql:81-106`
- Admin CRUD pattern: `src/lib/services/rooms.ts`, `src/pages/api/admin/rooms/`, `src/components/admin/ParticipantForm.tsx`
- Lessons: `context/foundation/lessons.md` (revoke/grant and truncate)

## Deviations

Recorded after implementation; the phase blocks above remain the plan as approved.

- **Phase 1, home-workshop check.** `check_participant_home_room()` now validates `home_room_id` only when the value changes, as well as no longer blocking room archives. Without this, a participant whose hidden, deprecated home workshop was archived could never be restored or saved: smoke's "admin can restore a participant" failed on exactly that. The running code keeps its checks whenever it actually edits the field. A roster pgTAP case covers it.
- **Phase 2 → 3, participant switch.** The participant type, schema and service move from `homeRoomId` to `groupId` in Phase 3, together with the form and pages that use them, so each phase still builds.
- **Phase 3, `adminFormAction()`.** This new helper in `src/lib/admin-action.ts` handles the plan's five id-less POST routes, alongside the existing `adminAction()`.
- **Phase 3, failed grid saves.** When the grid fails to save, the typed cells are not carried back in the flash cookie, because a full grid could exceed the cookie size. The browser already blocks duplicates before submitting, so the server-side rejection is a rare backstop.
- **Phase 4, smoke (4.2).** At the end of Phase 4, smoke passed 73 of 74 steps. The exception was the obsolete "a home workshop in use cannot be archived" step, which Phase 5 replaces. 4.2 was ticked with that exception, by decision.
- **Phase 5, smoke.** `participantSteps` creates a group instead of a home workshop. Group names use the run id's last 6 digits, to fit 20 characters. Anonymous `/participants` is checked as well. The full run is 90 steps.
- **Phase 5, rotation pgTAP setup.** The suite resets the rotation to weeks 1–6 with no current week inside its transaction, so it no longer depends on the local plan. Test 15 had assumed an empty current week and failed once the real plan (week III) was entered locally.
- **Local data.** The first `npx supabase db reset` during Phase 1 wiped the local stack's data, and the local admin was recreated. Later migrations were applied with `migration up`.

**Smaller drifts found by the implementation review** (`reviews/impl-review.md`, F8)

- The named "group twice in one week" check lives in the grid route (`duplicateInWeek` in `src/lib/rotation.ts`), not as a `gridSchema` refinement. The database constraint is still the backstop.
- The admin home's Plan zajęć card shows "Tydz. III", not a bare "III".
- `isWeekStale` builds the Warsaw date from `en-US` `formatToParts` rather than the `en-CA` format string. The result is the same and less locale-dependent.
- The smoke test creates two plan workshops, not one, so the duplicate-in-a-week step is a real test.
- In AGENTS.md, the new rule is reworded ("Where a participant belongs"), and the Participant data rule now says "a group" instead of "an optional home workshop".

**Fixes from the implementation review**

- F1: migration `20261025075516_lock_room_in_rotation_workshop_check.sql` makes `check_rotation_workshop()` read the room `for share`, so adding a column while that workshop is being archived can't leave the plan pointing at an archived workshop. This is the same fix S-02 made for caregiver workshops.
- F2: `workshopsSchema` requires at least one workshop, so an empty column list can't wipe the plan.
- F3: the rotation pgTAP suite also covers caregiver reads of columns and cells, caregiver delete and update attempts, and anon reads (60 tests).
- F4: adding a week maps a duplicate to "Ten tydzień został już dodany — odśwież stronę.", and the plain week forms on `/admin/schedule` submit only once.
- F5: the groups page counts archived members too, since they still block deleting a group.
- F6: the room delete message now mentions the plan.
- F7 (concurrent add and remove of weeks) was accepted as theoretical.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — groups, rotation and rules

#### Automated

- [x] 1.1 Migration applies cleanly on a fresh stack — d10260d
- [x] 1.2 Database tests pass — d10260d
- [x] 1.3 Existing smoke passes except the replaced home-workshop step — d10260d

#### Manual

- [x] 1.4 New tables exist with weeks 1–6 and one state row; participants unchanged — d10260d

### Phase 2: Server — types, schemas, services, rotation helpers

#### Automated

- [x] 2.1 Lint passes — 4ef04f9
- [x] 2.2 Type check passes — 4ef04f9
- [x] 2.3 Build passes — 4ef04f9

#### Manual

- [x] 2.4 isWeekStale behaves at the Warsaw Monday boundary — 4ef04f9

### Phase 3: Admin screens — groups, plan, participant group

#### Automated

- [x] 3.1 Lint, type check and build pass — c94a985
- [x] 3.2 Database tests still pass — c94a985

#### Manual

- [x] 3.3 The 2026 plan from schedule.docx saves and reloads exactly — c94a985
- [x] 3.4 Duplicate group in a week is rejected; a swap saves — c94a985
- [x] 3.5 Stale-week reminder shows and clears correctly — c94a985
- [x] 3.6 A workshop in the plan can't be archived until removed — c94a985
- [x] 3.7 Removing the current last week clears the current week — c94a985
- [x] 3.8 Participant group saves; form works at phone width without double submits — c94a985

### Phase 4: Participant schedule for every user

#### Automated

- [x] 4.1 Lint, type check and build pass — d2811a6
- [x] 4.2 Smoke passes — d2811a6

#### Manual

- [x] 4.3 Caregiver list shows group and this week's workshop on a phone — d2811a6
- [x] 4.4 Participant schedule shows the rotation with the current week highlighted — d2811a6
- [x] 4.5 Anonymous visitor is sent to sign-in — d2811a6

### Phase 5: Smoke, docs and roadmap

#### Automated

- [x] 5.1 Full local CI set passes — e785b4c
- [x] 5.2 Smoke passes locally including the schedule steps — e785b4c
- [x] 5.3 PR ci and smoke jobs pass on GitHub — e785b4c

#### Manual

- [x] 5.4 Real 2026 plan entered in production and a caregiver sees the right workshop — e785b4c
- [x] 5.5 Local plan unchanged after a local smoke run — e785b4c
