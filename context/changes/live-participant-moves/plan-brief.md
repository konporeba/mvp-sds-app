# Live Participant Moves — Plan Brief

> Full plan: `context/changes/live-participant-moves/plan.md`

## What & Why

A caregiver moves a participant to another room (the psychologist, a physiotherapist, another workshop) with two taps, and every online user sees it within 5 seconds, in the workshop lists and in the all-participants overview. This is the PRD's north-star flow (US-01, FR-010, FR-011) and its only real-time path.

## Starting Point

S-04 shipped the workshop attendance screen: an optimistic island that refetches `GET /api/attendance` every 10 s. Where a participant belongs is their group's workshop in the current rotation week. `/participants` is a static list with no live data, and there is no moves table or browser Supabase client. CI starts the local stack without Realtime.

## Desired End State

On any workshop row or overview row, "Przenieś" opens a room sheet and one tap moves the participant; "Wrócił" brings them back in one tap. A moved participant stays in their workshop's list, greyed, with a "u specjalisty · Psycholog" chip, and leaves the present count. People moved into a workshop show in a read-only "Goście" section. `/participants` becomes the live "who is where" list with room chips. A move made on one device appears on the others within 5 s, and a banner says when the data may be stale.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Moved participant in own list | Stays, greyed, chip and "Wrócił" | The home caregiver still sees who is theirs and can bring them back | Plan |
| Move targets | Any active room | FR-010 says "another room", and cover days need workshop-to-workshop moves | Plan |
| Who moves whom | Anyone, any status | Matches the PRD access table and answers "who moves back" | Plan |
| Storage | Append-only `participant_moves` log, newest row today wins | Nothing is overwritten, and S-06 has an order to work with | Plan |
| "Wrócił" | New row with null room = back to the plan | Follows the PRD rule that the schedule is the default | Plan |
| Counts | Ring = marked present and physically here; chip "u specjalisty" | FR-008 asks for who is currently in the workshop | Plan |
| Precedence | Absent beats away beats present beats unmarked | One rule keeps the list, overview and counts consistent | Plan |
| Live sync | Realtime as a signal, refetch the read model, 30 s poll as safety net | Meets 5 s on a metered SIM and reuses the S-04 merge logic | Plan |
| Overview | Live `/participants` list with room chips | Serves "where is X" and "who is in room Y" without a new page | Plan |
| Move UI | Row action in both lists, shared room sheet | Two taps, and specialists can bring people back from the overview | Plan |
| 5 s verification | pgTAP + HTTP smoke + automated Realtime check | The north-star bound is checked on every CI run | Plan |

## Scope

**In scope:** the move log and rules, the Realtime signal replacing polling, move and return actions, away rows and visitors, the live overview, smoke and docs.

**Out of scope:** the offline queue (S-06), past-day moves, a grouped board, history screens, push notifications, attendance in a room other than the own workshop.

## Architecture / Approach

`participant_moves` (append-only, RLS: read all, insert for today as yourself) is the source of truth, and both live tables are in the Realtime publication. A pure `resolveLocation` turns the plan, the week, today's moves and today's mark into one location and state; the workshop read model and the new overview read model both use it. The browser subscribes to Realtime only as a signal, refetches the JSON read model, polls every 30 s as a safety net, and pushes the cookie session's token to the socket without refreshing it itself.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Database | Move log, rules, RLS, publication, pgTAP | Grants and Realtime publication guard on hosted Supabase |
| 2. Server | Location rule, services, `/api/moves`, `/api/locations`, middleware | Precedence rule and archived-room edge cases |
| 3. Live sync | `useLiveSync` replaces polling, CI runs Realtime | Token handling: a second refresher would sign users out |
| 4. Workshop list | Picker sheet, away rows, visitors, new counts | Optimistic state versus the writer's own echo |
| 5. Live overview | `/participants` island with room chips | Keeping it consistent with the workshop lists |
| 6. Smoke and docs | HTTP and Realtime smoke, AGENTS.md, roadmap | Smoke needs a socket, so it is no longer dependency-free |

**Prerequisites:** S-04 shipped (done); Realtime available in the CI stack.
**Estimated effort:** about 6 sessions, one per phase.

## Open Risks & Assumptions

- Cookie sharing between the server and a browser Supabase client is the first of its kind here; Phase 3 verifies it across a JWT expiry before any UI depends on it.
- An absent participant's recorded move is hidden until the mark changes; this is a display rule, not a data rule.
- Conflicting offline moves are ordered by arrival at the server for now; S-06 may add a device time.

## Success Criteria (Summary)

- A move on one device shows on every other online device within 5 s, and an event arriving in under 5 s is asserted in the smoke test.
- Moves and returns take two taps and one tap on a phone.
- The overview shows every participant's current room, and the workshop count means "physically here".
