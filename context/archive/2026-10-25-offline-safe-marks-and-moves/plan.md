# Offline-Safe Marks and Moves Implementation Plan

## Overview

Roadmap item S-06 (`context/foundation/roadmap.md`), PRD FR-009, FR-010 and the NFR "marks and moves recorded while the connection drops are never lost, and become visible to others once the connection returns".

A caregiver keeps tapping present/absent and "Przenieś"/"Wrócił" while the tablet has no connection. Every tap goes into a durable on-device queue (IndexedDB) and replays, in order, when the connection returns. A service worker lets the workshop and overview screens open offline. The database learns to accept a tap that arrives late, recorded for the day and at the time it was tapped.

## Current State Analysis

- **One write seam per screen.** `send()` and `sendMove()` in `src/components/attendance/AttendanceList.tsx` and `sendMove()` in `src/components/attendance/LocationList.tsx` are the only places a mark or move leaves the device. A failed `fetch` rolls the optimistic change back and shows `NETWORK_ERROR` ("Brak połączenia — nie zapisano"). S-04 and S-05 left these as the queue seam.
- **Server decides time and day.** `attendance_marks.marked_at` and `participant_moves.moved_at` are `now()`; `day` defaults to `facility_today()`. RLS only accepts `day = facility_today()` (`supabase/migrations/20261025140000_create_attendance_marks.sql`, `…160000_create_participant_moves.sql`). `set_attendance()` deletes/inserts for today only.
- **Room check uses the current week only.** `check_attendance_mark` requires the room to be the participant's group's slot in `rotation_state.current_week`. There is no history of past rotation weeks.
- **Moves are ordered by `id`** (arrival at the server): `newestMoves()` in `src/lib/location.ts:34`.
- **No offline machinery.** No service worker, no IndexedDB, no manifest. A reload while offline shows the browser error page. `useLiveSync` (`src/components/hooks/useLiveSync.ts`) already ignores failed refetches and shows a stale banner after 60 s.
- **API routes.** `POST /api/attendance` and `POST /api/moves` validate with zod (`src/lib/schemas/attendance.ts`, `moves.ts`) and call `setAttendance()` / `moveParticipant()`. The middleware answers 401 as JSON for `STAFF_API_ROUTES`.
- **Tests.** Vitest for pure logic (`src/**/*.test.ts`, node environment), pgTAP in `supabase/tests/database/` (`attendance_rls.test.sql`, `moves_rls.test.sql`), HTTP smoke in `scripts/smoke.mjs` with `moveSteps`.

## Desired End State

- With the connection off, a caregiver can open `/workshop/<id>` or `/participants` (already visited), mark attendance, move and return participants. Rows show the change at once with a "czeka na wysłanie" marker; a banner says how many changes are waiting.
- Closing the tab or restarting the browser does not lose queued changes. They are sent, strictly in tap order per participant, when the connection returns; banner then reads "Wszystko zapisane".
- Other users see queued changes after they arrive, with the order decided by tap time: of two conflicting moves or marks, the later tap wins regardless of who syncs first.
- A change tapped on day D that arrives up to 3 days later is recorded for day D at its tap time. Items the server refuses (archived participant/room, room no longer valid) stay in a "Nie zapisano" list with the reason until dismissed.
- A 401 pauses the queue and shows the existing "Sesja wygasła" notice; after the same user signs in again the queue resumes. Another user's items are never sent as the new user.
- Verify: pgTAP, Vitest and smoke pass; the manual device checklist (phase 6) passes on an iOS and an Android tablet.

### Key Discoveries

- `src/lib/location.ts:34` `newestMoves` is the single place the "newest move" is decided; ordering by `(tappedAt, id)` changes the rule for both screens and the overview at once.
- `set_attendance` is `security invoker`; RLS policies carry the today-only rule (`attendance_marks_*_today`). A late tap needs both the function and the policies to accept a bounded past window.
- Deleting a mark clears it (row deleted). An old offline clear must not delete a newer mark, so the clear compares tap time with the stored `marked_at`.
- CI pushes migrations before deploying code (AGENTS.md): every migration here must be additive and keep the currently deployed `set_attendance` and `/api/moves` insert working.
- `supabase/config.toml` JWT/session expiry is the reason the queue must survive a 401.

## What We're NOT Doing

- No conflict-resolution UI; newest tap time wins silently.
- No tombstones for cleared marks: an online clear followed by an *older* offline mark for the same participant re-creates the mark. Accepted and listed in risks.
- No background sync API (`SyncManager`) — not available on iOS Safari. Replay runs while the app is open (on `online`, on visibility, on a timer).
- No offline use of admin screens, and no offline sign-in.
- No change to who may write what; only the day window and ordering rules change.
- No Playwright/E2E; no push notifications; no web app manifest/installability work beyond what the service worker needs.

## Implementation Approach

Server first (expand-only migration), then pure ordering logic, then the queue engine behind a hook, then wire it into the two screens, then the service worker, then smoke/docs.

Each queued item is `{ clientId (uuid), userId, kind: "mark" | "move", payload, tappedAt (ISO, device clock), day (Warsaw date of tappedAt), status: "pending" | "rejected", reason? }`. The engine sends items serially in tap order (one request at a time keeps per-participant order trivially). Network failure/5xx/401 leave the item pending and stop the run; 4xx domain refusals (404/409/422) mark it `rejected` with the Polish message. Success removes it.

The server clamps the device clock: `tapped_at` later than `now() + 5 min` is set to `now()`; a tap older than 3 days (by Warsaw day) is refused. Moves are idempotent through a unique `client_id`; marks are naturally idempotent because re-applying the same `(status, tapped_at)` is a no-op under "ignore older or equal".

For a backfilled day the room check cannot know which rotation week applied then. It relaxes to: the room is a slot room of the participant's group in *any* week of `rotation_slots`. For today it stays the strict current-week check. This keeps "stored `room_id` is the participant's own workshop" true for monthly totals except in the rare case of a week switch between the tap and the replay landing on a different workshop of the same group.

## Critical Implementation Details

- **Expand-only, two function names.** Keep `set_attendance(uuid, uuid, attendance_status)` untouched for the deployed code; add `set_attendance_at(...)` with the extra `p_tapped_at timestamptz` rather than an overload (PostgREST resolves overloads by named args and an optional argument makes calls ambiguous). The new RLS policies must also keep accepting every write the old policies accepted. The `day` window policies replace the today-only ones in the same migration; the old function still sets today, which stays inside the window.
- **Day comes from the tap.** `day` is derived from `tapped_at` in Warsaw time by the trigger/function, never taken from the client, so a client cannot choose an arbitrary day inside the window independently of the time.
- **Queue ↔ user binding.** The page passes the signed-in user id to the island (`Astro.locals.user.id`). The queue only sends items whose `userId` matches; others are kept and shown as "Nie zapisano — zapisane przez innego użytkownika" without sending. Sign-out must not clear the queue.
- **Service worker caches personal data.** Cached list JSON and pages contain participant names, so the sign-out handler must clear the SW caches (queue stays).

## Phase 1: Database — tap time, late window, idempotency (expand only)

### Overview

Moves and marks carry the device tap time, accept a bounded past window and are safe to retry.

### Changes Required:

#### 1. Migration for moves

**File**: `supabase/migrations/20261026090000_offline_moves.sql` (timestamp adjustable)

**Intent**: Add `tapped_at` and `client_id` to `participant_moves`; accept past days within 3 days; derive `day` from `tapped_at`; clamp future taps.

**Contract**: `alter table participant_moves add column tapped_at timestamptz not null default now(), add column client_id uuid` with a unique index on `client_id` (nullable, so old code is unaffected). A before-insert trigger sets `tapped_at = least(tapped_at, now() + interval '5 minutes')` clamp to `now()` when later, raises `move_too_old` (check_violation) when the Warsaw date of `tapped_at` is more than 3 days before `facility_today()`, and sets `day` from `tapped_at` at Warsaw time. The insert policy changes from `day = facility_today()` to `day between facility_today() - 3 and facility_today()` and still requires `moved_by = auth.uid()`. Insert uses `on conflict (client_id) do nothing` from the service layer. Index `(day, participant_id, tapped_at, id)` for the new ordering. Still no update/delete/truncate grants. Existing `moved_at` stays server time (receipt) and keeps its meaning.

#### 2. Migration for marks

**File**: same migration file or a sibling `…_offline_attendance.sql`

**Intent**: Add `set_attendance_at` and widen RLS to the window; make the room trigger day-aware.

**Contract**: `set_attendance_at(p_participant_id uuid, p_room_id uuid, p_status attendance_status, p_tapped_at timestamptz) returns timestamptz`, `security invoker`, same clamp/too-old rules (`attendance_too_old`), day from `p_tapped_at` in Warsaw. For a status: upsert, but `on conflict … do update … where attendance_marks.marked_at <= excluded.marked_at` so an older tap never overwrites a newer mark; `marked_at = p_tapped_at`. For null status: `delete … where day = <tap day> and marked_at <= p_tapped_at`. Returns the stored `marked_at` (the existing row's when the write was ignored) so the client can reconcile. Policies `attendance_marks_{insert,update,delete}_today` are replaced by `…_window` using `day between facility_today() - 3 and facility_today()`. `check_attendance_mark`: when `new.day = facility_today()` the existing current-week check; otherwise the room must be a `rotation_slots.room_id` for the participant's group in any week. Revoke/grant `set_attendance_at` like `set_attendance`. Truncate stays revoked.

#### 3. pgTAP

**File**: `supabase/tests/database/moves_rls.test.sql`, `attendance_rls.test.sql`

**Intent**: Prove the new rules and that the old paths still work.

**Contract**: Tests for: late move within window accepted with `day` = tap day; older than 3 days refused; future `tapped_at` clamped; duplicate `client_id` inserts no second row; update/delete/truncate still refused for moves. For marks: older tap does not overwrite a newer mark (and returns the stored time); older clear does not delete a newer mark; newer clear deletes; past-day mark accepted for a slot room in another week, refused for a room outside the group's slots; today's strict check unchanged; old `set_attendance` still works; the `*_today` behaviours still hold. Adjust `plan(n)`.

### Success Criteria:

#### Automated Verification:

- Migration applies on a fresh reset: `npx supabase db reset`
- Database tests pass: `npx supabase test db`

#### Manual Verification:

- Review that the migration only adds (no drop/rename) so the deployed code keeps working between migration and deploy.

**Implementation Note**: pause for confirmation after this phase.

---

## Phase 2: Ordering and services in app code

### Overview

The app decides "newest" by tap time and accepts `clientId` / `tappedAt` end to end.

### Changes Required:

#### 1. Location rule

**File**: `src/lib/location.ts`, `src/lib/location.test.ts`

**Intent**: A move's order is `(tappedAt, id)`; the newest by that wins.

**Contract**: `MoveRow` gains `tappedAt: string`. `newestMoves` compares `tappedAt` (parsed), then `id`. `movedAt` stays for display. Tests: later tap with lower id wins; equal tap time falls back to id; unchanged behaviours for archived-room and return-to-plan.

#### 2. Services and schemas

**File**: `src/lib/schemas/attendance.ts`, `src/lib/schemas/moves.ts`, `src/lib/services/moves.ts`, `src/lib/services/attendance.ts`, `src/pages/api/attendance.ts`, `src/pages/api/moves.ts`, `src/types.ts`

**Intent**: Accept optional `clientId` (uuid) and `tappedAt` (ISO datetime) on both POST bodies; `moveParticipant` inserts with `client_id`/`tapped_at` and tolerates a duplicate; `setAttendance` calls `set_attendance_at` when `tappedAt` is given and the old `set_attendance` otherwise. `listTodaysMoves` selects `tapped_at` and orders accordingly. Map `move_too_old` / `attendance_too_old` to a Polish message with HTTP 422 via the existing error maps.

**Contract**: The POST responses stay `{ move }` / `{ mark }`; a duplicate move returns the original row's `movedAt`. `AttendanceMark.markedAt` for a replay is the stored time.

### Success Criteria:

#### Automated Verification:

- Unit tests pass: `npm test`
- Types: `npx astro check`
- Lint: `npm run lint`

#### Manual Verification:

- None beyond phase 3's screens.

---

## Phase 3: Queue engine and hook

### Overview

A durable, ordered, user-bound queue that is independent of React.

### Changes Required:

#### 1. Store and engine

**File**: `src/lib/offline-queue.ts` (+ `src/lib/offline-queue.test.ts`)

**Intent**: IndexedDB wrapper (no library) and a pure replay engine that takes a `send` function so it can be tested with a fake store.

**Contract**: `enqueue(item)`, `list()`, `remove(clientId)`, `markRejected(clientId, reason)`, `dismiss(clientId)`. `run(send, userId)`: iterates pending items of that user in `tappedAt` order, one at a time; `send` returns `ok | rejected(reason) | retry | unauthorized`; `retry`/`unauthorized` stop the run and leave the item pending. IndexedDB unavailable (private mode) → falls back to an in-memory store and reports `durable: false`. Tests: ordering, stop on retry, rejection keeps the item, foreign-user items untouched, duplicate enqueue by `clientId` ignored.

#### 2. Hook

**File**: `src/components/hooks/useWriteQueue.ts`

**Intent**: Expose `{ items, pendingCount, rejected, enqueue, dismiss, online, paused }` to the islands; triggers a run on mount, on `online`, on `visibilitychange`, after each enqueue, and on a 15 s timer while items are pending. Calls the existing endpoints with `clientId`/`tappedAt`. After a successful run it asks the island to refetch.

**Contract**: 401 sets `paused` (island shows the existing expired notice); network error/5xx → retry; 400/404/409/422 → rejected with the server's Polish message. Takes `userId`.

### Success Criteria:

#### Automated Verification:

- `npm test`, `npm run lint`, `npx astro check`

#### Manual Verification:

- Queue persists across a reload in a browser devtools "Offline" session (checked after phase 4).

---

## Phase 4: Wire the screens

### Overview

Replace the direct `fetch` writes with the queue and show queue state.

### Changes Required:

#### 1. Workshop list and overview

**File**: `src/components/attendance/AttendanceList.tsx`, `src/components/attendance/LocationList.tsx`, `src/pages/workshop/[roomId].astro`, `src/pages/participants/index.astro`

**Intent**: `send` and `sendMove` apply the optimistic change, enqueue, and no longer roll back on a network error. Pass `userId` from `Astro.locals.user` to both islands. A refetch while items are pending for a participant keeps the optimistic row (extend the existing pending-ids merge to cover queued participants, not only in-flight ones).

**Contract**: A banner (`role="status"`): "Offline — N zmian czeka na wysłanie" / "Wysyłanie…" / "Wszystko zapisane" (shown briefly). A small pending icon with accessible text on rows with queued items. A "Nie zapisano" section lists rejected items (person, action, time, reason) with a dismiss button. Remove `NETWORK_ERROR` rollback paths; keep rollback for 4xx rejections only through the "Nie zapisano" list (the row refetches to server truth).

#### 2. Shared presentational piece

**File**: `src/components/attendance/QueueStatus.tsx`

**Intent**: Banner + rejected list used by both islands (no duplication). Tailwind via `cn()`, Polish copy.

### Success Criteria:

#### Automated Verification:

- `npm run lint`, `npx astro check`, `npm test`, `npm run build`

#### Manual Verification:

- Devtools offline: mark and move several participants, reload, still listed as pending; go online, rows settle and a second browser sees them.
- Two tabs/devices make conflicting moves offline; the later tap wins after both sync.
- A rejected item (archive the participant meanwhile) appears under "Nie zapisano" and can be dismissed.
- Session expiry shows the sign-in notice and queued items are sent after signing in again.

---

## Phase 5: Service worker

### Overview

The screens open offline after one online visit.

### Changes Required:

#### 1. Worker and registration

**File**: `public/sw.js`, `src/layouts/Layout.astro` (registration script), `src/pages/api/auth/signout.ts` + signin form/sign-out button (cache clear message)

**Intent**: Cache-first for hashed static assets (`/_astro/*`, fonts); network-first with cache fallback for the pages `/workshop/*`, `/participants` and for `GET /api/attendance` and `GET /api/locations`; never cache other API routes or POSTs. Versioned cache name with old caches deleted on activate. On sign-out the page posts a message and the worker deletes the data caches (assets stay).

**Contract**: Registered at scope `/`; registration failure is ignored. `/api/admin/*`, `/auth/*` are not cached. The `Cache-Control` of cached HTML is not trusted; the worker decides.

### Success Criteria:

#### Automated Verification:

- `npm run build`, `npm run lint`, `npx astro check`
- (If the worker has pure URL-matching helpers, Vitest covers them.)

#### Manual Verification:

- Visit a workshop and `/participants`, go offline, reload both: they open with the last data and mark/move still work.
- After sign-out, the cached pages/JSON are gone (open offline → browser error, not another user's list).
- After a deploy with changed assets the worker updates and no stale shell remains.

---

## Phase 6: Smoke, docs and device check

### Overview

Cover the HTTP contract, align the written rules, and verify on real tablets.

### Changes Required:

#### 1. Smoke

**File**: `scripts/smoke.mjs`

**Intent**: In the move/attendance steps replay a late item: POST `/api/moves` twice with the same `clientId` (one row), a move with an older `tappedAt` than an existing one (existing stays newest), a mark with an older `tappedAt` (ignored), and a tap beyond the window (422).

#### 2. Docs

**File**: `AGENTS.md`, `README.md`, `context/foundation/roadmap.md` (at archive time)

**Intent**: Update the hard rules: attendance marks and moves are for today *or a queued tap up to 3 days old*, "newest move" is by `tapped_at` then `id`, `set_attendance_at` alongside `set_attendance`. README: offline behaviour and the manual device checklist.

### Success Criteria:

#### Automated Verification:

- All CI checks: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db`
- Smoke passes: `npm run smoke`

#### Manual Verification:

- On a real iOS tablet and Android tablet (F-02 production): airplane mode, mark and move, close and reopen the browser, reconnect: everything arrives and other devices see it.
- Clock check: with a tablet clock set 1 hour wrong, moves still order sensibly and a future clock is clamped.

---

## Testing Strategy

### Unit Tests:

- `location.ts` ordering by `(tappedAt, id)`.
- Queue engine: order, stop on retry, rejection, foreign user, dedupe, in-memory fallback.

### Integration Tests:

- pgTAP for window, clamp, idempotency, newest-wins marks/clears, any-week room rule, old function still works.
- Smoke replays duplicate/older/too-old items over HTTP.

### Manual Testing Steps:

1. Devtools offline: mark, move, return; reload; check pending markers.
2. Reconnect; second device sees changes within the usual live-sync time.
3. Conflicting offline moves from two devices; later tap wins.
4. Let a session expire offline, sign in, queue flushes.
5. Repeat key steps on the iOS and Android tablets.

## Performance Considerations

Replay is serial (one request at a time); a day's worth of taps is tens of items. Cached list JSON is small.

## Migration Notes

Additive only: new nullable `client_id`, new `tapped_at` with default, new function, replaced policies that are supersets of the old ones. Existing rows get `tapped_at = now()` at migration time; set `tapped_at = moved_at` for existing rows in the migration so history keeps its order. Roll forward only; contract steps (dropping the old `set_attendance`) belong to a later change.

## Risks & Assumptions

- Tablet clocks are trusted within the 5 min / 3 day bounds; a clock that is hours off misorders moves between devices.
- An online clear followed by an older offline mark re-creates the mark (no tombstone).
- A rotation week switch between tap and replay may store a different workshop of the same group for a backfilled day.
- iOS may evict IndexedDB for sites unused for 7 days; the queue is normally flushed far sooner.
- Background sync is unavailable on iOS: items only send while the app is open.

## References

- Roadmap: `context/foundation/roadmap.md` (S-06), PRD NFRs in `context/foundation/prd.md`
- Prior plan: `context/archive/2026-10-25-live-participant-moves/plan.md`
- Seams: `src/components/attendance/AttendanceList.tsx` (`send`, `sendMove`), `src/components/attendance/LocationList.tsx` (`sendMove`), `src/lib/location.ts:34`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database — tap time, late window, idempotency (expand only)

#### Automated

- [x] 1.1 Migration applies on a fresh reset: `npx supabase db reset` — 1611cd2
- [x] 1.2 Database tests pass: `npx supabase test db` — 1611cd2

#### Manual

- [x] 1.3 Migration only adds (no drop/rename) so deployed code keeps working — 1611cd2

### Phase 2: Ordering and services in app code

#### Automated

- [x] 2.1 Unit tests pass: `npm test` — d4b65fe
- [x] 2.2 Types pass: `npx astro check` — d4b65fe
- [x] 2.3 Lint passes: `npm run lint` — d4b65fe

### Phase 3: Queue engine and hook

#### Automated

- [x] 3.1 Unit tests pass: `npm test` — a501e3b
- [x] 3.2 Lint and types pass: `npm run lint`, `npx astro check` — a501e3b

#### Manual

- [x] 3.3 Queue persists across a reload in devtools offline — 95ea141

### Phase 4: Wire the screens

#### Automated

- [x] 4.1 Lint, types, tests and build pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build` — 95ea141

#### Manual

- [x] 4.2 Offline marks and moves survive a reload and arrive after reconnect — 95ea141
- [x] 4.3 Conflicting offline moves from two devices: the later tap wins — 95ea141
- [x] 4.4 A rejected item appears under "Nie zapisano" and can be dismissed — 95ea141
- [x] 4.5 Session expiry pauses the queue and it flushes after signing in again — 95ea141

### Phase 5: Service worker

#### Automated

- [x] 5.1 Build, lint and types pass: `npm run build`, `npm run lint`, `npx astro check` — fd20201

#### Manual

- [x] 5.2 Workshop and overview reload offline with last data and still accept marks and moves — fd20201
- [x] 5.3 Sign-out removes cached pages and list JSON — fd20201
- [x] 5.4 A deploy with changed assets updates the worker with no stale shell — fd20201

### Phase 6: Smoke, docs and device check

#### Automated

- [x] 6.1 All CI checks pass: `npm run lint`, `npx astro check`, `npm test`, `npm run build`, `npx supabase test db` — e0b4e68
- [x] 6.2 Smoke passes: `npm run smoke` — e0b4e68

#### Manual

- [x] 6.3 iOS and Android tablets: airplane-mode marks and moves arrive after reconnect, also after closing the browser — e0b4e68
- [x] 6.4 Wrong tablet clock: ordering stays sensible and a future clock is clamped — e0b4e68
