# Offline-Safe Marks and Moves — Plan Brief

> Full plan: `context/changes/offline-safe-marks-and-moves/plan.md`

## What & Why

A caregiver keeps marking attendance and moving participants while the facility's unstable mobile connection drops, and nothing is lost: every tap is queued on the device and delivered, in order, when the connection returns. This is the PRD's offline NFR and a hard product rule.

## Starting Point

Both screens already send writes through one function each (`send`, `sendMove`) that rolls back on a network error. The database stamps time with `now()`, accepts only today's writes, and orders moves by arrival. There is no service worker or local storage.

## Desired End State

Offline, the workshop list and overview still open and accept taps, with a banner and per-row marker for waiting changes. After reconnecting, changes arrive in tap order, are recorded for the day they were tapped, and anything the server refuses stays visible until dismissed.

## Key Decisions Made

| Decision | Choice | Why | Source |
| --- | --- | --- | --- |
| Which move is latest | Device tap time, then id | Matches what happened in the room, not who syncs first | Plan |
| Same rule for marks | Newest tap wins; older clear can't delete a newer mark | Same final state regardless of sync order | Plan |
| Late replay | Recorded for the tap day, up to 3 days back | "Never lost" holds across midnight | Plan |
| Queue storage | IndexedDB, in-memory fallback | Survives reload and restart on iOS and Android | Plan |
| Reload offline | Service worker caches shell, pages, last list | Tablets get reloaded and backgrounded | Plan |
| Duplicates | Client-generated id, unique on moves | Safe retries after a lost response | Plan |
| Replay | Every item, in order, serially | Moves are append-only history | Plan |
| Refused items | Kept in "Nie zapisano" until dismissed | Nothing disappears silently | Plan |
| Session expiry | Pause, keep queue, resume for the same user | Nothing lost; respects RLS `moved_by` | Plan |
| Testing | Vitest + pgTAP + smoke; real tablets by hand | Fits existing layers, no new tooling | Plan |

## Scope

**In scope:** DB tap time/window/idempotency, ordering rule, queue engine and hook, UI state, service worker, smoke, docs.

**Out of scope:** conflict UI, tombstones, Background Sync, offline admin or sign-in, E2E browser tests.

## Architecture / Approach

Expand-only migration adds `tapped_at`, `client_id`, `set_attendance_at` and a 3-day RLS window. The client queues `{clientId, userId, tappedAt, payload}` items in IndexedDB; a serial engine replays them, treating network/5xx/401 as retry and 4xx as rejected. A hand-written service worker caches assets, pages and list JSON.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Database | tap time, window, idempotency, pgTAP | Relaxing the room check for past days |
| 2. App ordering/services | `(tappedAt, id)` rule, new params | Keeping old API calls working |
| 3. Queue engine | durable ordered replay + hook | iOS storage, 401 and user binding |
| 4. Screens | banner, markers, "Nie zapisano" | Optimistic rows vs refetch |
| 5. Service worker | offline open of the screens | Cache invalidation, sign-out leakage |
| 6. Smoke, docs, devices | HTTP checks, rules updated, tablet test | Real-device behaviour |

**Prerequisites:** S-05 done (it is); F-02 production for device checks.
**Estimated effort:** ~5–6 sessions across 6 phases.

## Open Risks & Assumptions

- Tablet clocks are trusted within 5 min / 3 days.
- An online clear followed by an older offline mark re-creates the mark.
- A rotation switch between tap and replay may store another workshop of the same group.
- No Background Sync on iOS: items send only while the app is open.

## Success Criteria (Summary)

- Offline taps survive reload and browser restart and reach other users after reconnecting.
- Conflicting offline taps resolve by tap time, not sync order.
- Refused items are visible, never silently dropped.
