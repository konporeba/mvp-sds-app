# Rooms and Participant Roster — Plan Brief

> Full plan: `context/changes/rooms-and-participant-roster/plan.md`

## What & Why

The manager needs to put the facility's rooms and participants into the app. Every later feature depends on them: who is in which workshop, moves to specialists, decision reminders and monthly attendance. This change (roadmap S-01, PRD FR-005/FR-006) adds that roster. It also moves the whole app to Polish and to the facility's design system, so every later screen is built once, in its final look.

## Starting Point

The database has only user roles (`profiles`), with an established RLS pattern and a lessons rule on table grants. `/admin` is a placeholder. The UI is English in the starter's purple theme. The "mvp-sds" design canvas already defines the target look (Earthy Forest palette, glass cards, light/dark mode, Polish copy).

## Desired End State

The manager signs in to a Polish app that looks like the canvas and follows the device's light or dark setting. Under "Pokoje" she adds workshops and specialist rooms. Under "Uczestnicy" she adds participants with a name, an optional home workshop, the current decision (kind, start, end) and the next plan evaluation date. She can archive and restore either, or delete a mistake. Caregivers can read names and rooms but never the dates, and the database enforces that.

## Key Decisions Made

| Decision             | Choice                                                                   | Why (1 sentence)                                                                                    |
| -------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Decisions            | Current decision only: kind (3 months / 1 year / 2 years), start, end    | Exactly what reminders need, with the least personal data; paper keeps the history.                 |
| Plan evaluation      | The manager enters the next due date directly                            | Matches the PRD's "if the evaluation date has not been updated" and handles irregular dates.        |
| Room kinds           | `workshop` or `specialist`                                               | Caregiver assignment, "own workshop" attendance and the overview all need the distinction.          |
| Home workshop        | Optional, workshops only                                                 | Matches the design's per-workshop totals and gives S-10 a source; to be confirmed with the manager. |
| Removing             | Archive and restore; delete only while nothing references the record     | Keeps future attendance history intact while still allowing typo fixes.                             |
| Caregiver access     | Names, home workshop and active rooms only; dates in an admin-only table | Data minimisation on staff phones, enforced in RLS, not just hidden in the UI.                      |
| Validation           | Same names allowed; end > start; all-or-none decision; unique room names | Blocks real mistakes without blocking real people who share a name.                                 |
| Language             | Polish everywhere, including existing screens; no i18n framework         | One consistent language from the first real feature, and cheaper than translating later.            |
| Design               | Adopt the mvp-sds design system in this change                           | The first real feature already looks like the product (your choice over a separate restyle change). |
| Light/dark           | Follows the device setting; no toggle                                    | The canvas defines both modes but no switch.                                                        |
| Fonts                | Self-hosted Inter + Plus Jakarta Sans (npm)                              | Avoids Google Fonts IP transfer (GDPR) and a third-party request on weak Wi-Fi.                     |
| First roster load    | Typed in through the forms                                               | No import code for a one-off job; every row passes the same validation.                             |
| Saving a participant | One `save_participant` database function (participant + dates together)  | Two separate writes could leave a participant without its dates.                                    |

## Scope

**In scope:**

- Migration for rooms, participants and deadlines, with RLS, triggers and pgTAP tests
- Design tokens, fonts and light/dark mode, plus a new app shell (sidebar on desktop, bottom bar on phone)
- Polish and restyled sign-in, dashboard and admin landing
- Admin CRUD screens and API for rooms and for participants
- Smoke steps for both, including caregiver access checks

**Out of scope:** decision history, computing evaluation dates, CSV import, caregiver-facing lists or locations (S-04/S-05), schedules (S-03), reminders or countdowns (S-07), caregiver workshop assignment (S-02), a theme toggle, i18n, a retention policy, search and pagination.

## Architecture / Approach

Three new tables: `rooms`, `participants` (caregiver-readable when active), and `participant_deadlines` (admin-only, one row per participant). Triggers enforce the rules later slices depend on, and one `security invoker` function saves a participant atomically. Each admin screen is an Astro page with a React form island. The island validates with the same zod schema the API route uses, then does a plain form POST. The route calls a service module in `src/lib/services/` that maps database errors to Polish messages, then redirects with a notice or error. The existing middleware already guards `/admin` and `/api/admin`.

## Phases at a Glance

| Phase                             | What it delivers                                                       | Key risk                                                          |
| --------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1. Data model and access rules    | Tables, triggers, policies, `save_participant`, pgTAP proof            | Getting the shape wrong forces rework in five later slices        |
| 2. Design system and Polish shell | Canvas look in both modes, Polish copy, new navigation; same behaviour | Scope creep into a full redesign; glass performance on tablets    |
| 3. Rooms administration           | `/admin/rooms` CRUD, and the admin form/API pattern                    | Pattern choices here get copied into every later admin screen     |
| 4. Participants administration    | `/admin/participants` roster and form with dates                       | Date handling (time-zone day shifts) and the decision fieldset UX |

**Prerequisites:** F-01 (roles) and F-02 (deploy pipeline), both done. A local Supabase (Docker) and Node 24.22.1 for development.
**Estimated effort:** about 4–5 sessions, one per phase, with Phase 2 the largest.

## Open Risks & Assumptions

- "Home workshop = a fixed home workshop" is assumed for S-10. If the manager says "own workshop" means the day's scheduled workshop, the field becomes a default only.
- Polish role label for caregivers is "Pracownik". The manager may prefer another term (e.g. "Terapeuta").
- Adopting the design system in this change roughly doubles its UI work. Phase 2 must stay limited to the existing pages and the shell.
- Archived participants are kept indefinitely until a retention rule is agreed; delete covers erasure requests.

## Success Criteria (Summary)

- The manager can enter the real roster (rooms and about 32 participants) on desktop or phone, in Polish, without help.
- A caregiver account can read active names and rooms but no decision or evaluation date, whether through the UI or the database API.
- CI proves the access rules (pgTAP) and the admin flows (smoke) on every PR.
