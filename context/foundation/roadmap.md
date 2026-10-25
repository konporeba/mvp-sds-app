---
project: SDS
version: 1
status: draft
created: 2026-10-23
updated: 2026-10-25
prd_version: 1
main_goal: quality
top_blocker: time
milestone_id: sds-first-release
milestone_seq: 1
milestone_status: done
---

# Roadmap: SDS

> Derived from `context/foundation/prd.md` (v1) + auto-researched codebase baseline.
> Edit-in-place; archive when superseded.
> Slices below are listed in dependency order. The "At a glance" table is the index.

## Milestone

**M-1: SDS first release** — Status: done

- **Intent:** Staff see where every participant is, mark attendance and moves even offline, the admin is reminded before decisions and plan evaluations expire, and a shared calendar, password resets and monthly attendance totals are in place.
- **Source materials:** `context/foundation/prd.md` (v1)
- **Done when:** every F-NN and S-NN below is `done`.
- **Scope anchors:** the PRD's functional requirements FR-001 to FR-018 and user story US-01.

## Vision recap

Natalia manages a day-support facility where participants move between workshops and specialists during the day, and staff waste time searching the building for them. SDS gives every staff member a live view of where each participant is, reminds Natalia before decisions and plan evaluations expire, replaces the Messenger group with a shared calendar, and totals monthly attendance — working alongside the paper records the regional office inspects, not replacing them.

## North star

**S-05: Caregiver moves a participant to another room and every user sees the new location within 5 seconds** — this is the first primary success criterion and the PRD's only user story (US-01); with `quality` as the sequencing goal, it lands only after the schedule it starts from and the access rules it relies on are correct.

> "North star" here means the smallest end-to-end flow whose successful delivery would prove the product works — it is placed as early as its prerequisites allow, because everything else only matters if caregivers stop searching the building.

## At a glance

| ID   | Change ID                    | Outcome (user can …)                                                                                  | Prerequisites | PRD refs                              | Status      |
| ---- | ---------------------------- | ----------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------- | ----------- |
| F-01 | admin-only-access            | (foundation) public sign-up is gone; admin and caregiver roles exist and are enforced in the database | —             | Access Control, FR-003                | done        |
| F-02 | production-deploy-pipeline   | (foundation) merges to main reach a production environment, with server errors visible                | —             | NFR (mobile browsers), NFR (5 s sync) | done        |
| S-01 | rooms-and-participant-roster | admin can manage rooms and add/edit participants with their decision and plan dates                   | F-01          | FR-005, FR-006                        | done        |
| S-02 | caregiver-accounts           | admin can create a caregiver account and assign a workshop; the caregiver logs in straight into it    | F-01, S-01    | FR-001, FR-003, FR-004                | done        |
| S-03 | annual-schedule              | admin can build each participant's annual schedule; any user can open a participant's schedule        | S-01          | FR-007, FR-018                        | done        |
| S-04 | workshop-attendance          | caregiver sees who is in their workshop now, with a count, and marks attendance                       | S-02, S-03    | FR-008, FR-009                        | done        |
| S-05 | live-participant-moves       | caregiver moves a participant to another room and every user sees it within 5 s                       | S-04, F-02    | US-01, FR-010, FR-011, NFR (5 s sync) | done        |
| S-06 | offline-safe-marks-and-moves | caregiver keeps marking and moving while offline; nothing is lost when the connection returns         | S-05          | FR-009, FR-010, NFR (offline)         | done        |
| S-07 | deadline-reminders           | admin is reminded in the app and by email before decisions and plan evaluations fall due              | S-01, S-02    | FR-012, FR-013                        | done        |
| S-08 | shared-calendar              | admin creates events; every user sees the calendar and is notified of new events                      | S-07          | FR-014, FR-015                        | done        |
| S-09 | password-reset               | admin can reset a user's password and the new one is emailed                                          | S-02          | FR-002                                | done        |
| S-10 | monthly-attendance-totals    | admin sees each participant's attended days per month                                                 | S-04          | FR-016                                | done        |

## Streams

Navigation aid — groups items that share a Prerequisites chain. Canonical ordering still lives in the dependency graph below; this table is the proposed reading order across parallel tracks.

| Stream | Theme                      | Chain                                                                   | Note                                                                                                             |
| ------ | -------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| A      | Who is where               | `F-01` → `S-01` → `S-02` / `S-03` (parallel) → `S-04` → `S-05` → `S-06` | The path to the first flow shipped end to end; offline safety follows it directly because `quality` is the goal. |
| B      | Production & device checks | `F-02`                                                                  | Joins Stream A at `S-05`; real iOS/Android tablets on the facility network verify the 5 s and offline promises.  |
| C      | Reminders & calendar       | `S-07` → `S-08`                                                         | Branches off Stream A after `S-02`; runs in parallel with `S-03`–`S-06`.                                         |
| D      | Admin upkeep & reporting   | `S-09` / `S-10` (parallel)                                              | `S-09` branches after `S-02`; `S-10` after `S-04`. Both are independent of each other.                           |

## Baseline

What's already in place in the codebase as of `2026-10-23` (auto-researched + user-confirmed).
Foundations below assume these are present and do NOT re-scaffold them.

- **Frontend:** present — Astro 7 SSR + React 19 islands, Tailwind 4, one shadcn component (`src/layouts/Layout.astro`, `src/components/ui/button.tsx`).
- **Backend / API:** partial — only the starter's auth endpoints (`src/pages/api/auth/`); no domain endpoints, no `src/lib/services/`.
- **Data:** partial — Supabase client and local config wired (`src/lib/supabase.ts`, `supabase/config.toml`); no migrations, tables or access policies.
- **Auth:** partial — email/password sign-in with cookie sessions and a route guard (`src/middleware.ts:4`); public sign-up still live (`src/pages/api/auth/signup.ts`, `src/pages/auth/signup.astro`, `enable_signup = true` in `supabase/config.toml`); no roles, no admin account creation.
- **Deploy / infra:** partial — Cloudflare target configured (`wrangler.jsonc`); CI runs lint, astro check, build and the smoke test (`.github/workflows/ci.yml`); no deploy-on-merge.
- **Observability:** partial — platform observability enabled in `wrangler.jsonc`; no application-level error reporting.
- **Not present (declared as manual additions in `tech-stack.md`):** scheduled jobs, email sending, offline queueing of attendance marks and moves.

## Foundations

### F-01: Admin-only access and roles

- **Outcome:** (foundation) public sign-up is removed end to end, Natalia's single admin account exists, and every user carries an admin or caregiver role that database access policies and the route guard can check.
- **Change ID:** admin-only-access
- **PRD refs:** Access Control, FR-003
- **Unlocks:** S-01 (admin-only room and participant editing), S-02 (admin-created accounts), and the per-role access policy pattern every later slice reuses.
- **Prerequisites:** —
- **Parallel with:** F-02
- **Blockers:** —
- **Unknowns:**
  - How is Natalia's admin account created in production — seeded once by the developer, or via a one-off setup step? — Owner: user. Block: no.
- **Risk:** Sequenced first because the live public sign-up breaks a hard product rule and every table added later needs a role to write its policies against; scope stays at roles + lock-down — account creation itself belongs to S-02.
- **Status:** done

### F-02: Production deploy pipeline

- **Outcome:** (foundation) a merge to main deploys the app to a production environment backed by a production database, and server-side errors are visible to the developer.
- **Change ID:** production-deploy-pipeline
- **PRD refs:** NFR (mobile browsers), NFR (5 s sync)
- **Unlocks:** the device verification path for S-05 and S-06 — checking the 5 s update and offline delivery on the facility's own iOS and Android tablets over its mobile network, which a local machine cannot reproduce.
- **Prerequisites:** —
- **Parallel with:** F-01, S-01, S-02, S-03, S-04, S-07, S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:**
  - Do the production database project and hosting account exist, with their secrets available to CI? — Owner: user. Block: no.
- **Risk:** Sequenced early because `quality` is the goal and the two hardest promises (5 s sync, nothing lost offline) can only be proven on real devices; kept to deploy + error visibility, no dashboards.
- **Status:** done

## Slices

### S-01: Rooms and participant roster

- **Outcome:** admin can manage the list of rooms (workshops and specialists such as the psychologist) and add and edit participants with first and last name, decision dates and plan evaluation dates.
- **Change ID:** rooms-and-participant-roster
- **PRD refs:** FR-005, FR-006
- **Prerequisites:** F-01
- **Parallel with:** F-02
- **Blockers:** —
- **Unknowns:** —
- **Risk:** First domain data in the app; the data-minimisation rule (names and dates only — no health, address or contact fields) must be locked in here because every later slice reads these records.
- **Status:** done

### S-02: Caregiver accounts and workshop assignment

- **Outcome:** admin can create a caregiver account with the password sent to the caregiver's chosen email and assign them to a workshop; the caregiver logs in and opens straight into that workshop.
- **Change ID:** caregiver-accounts
- **PRD refs:** FR-001, FR-003, FR-004
- **Prerequisites:** F-01, S-01
- **Parallel with:** S-03, F-02
- **Blockers:** —
- **Unknowns:**
  - Which email service sends account, reminder and calendar mail, and from what sender address? — Owner: user. Block: no. **Resolved:** Resend, sending from the user's own verified domain; the sender address is the `EMAIL_FROM` secret (`sendEmail` in `src/lib/email.ts`, reused by S-07, S-08 and S-09).
- **Risk:** Introduces outbound email for the first time; S-07, S-08 and S-09 reuse it, so delivery failures must be visible rather than silent.
- **Status:** done

### S-03: Annual schedule

- **Outcome:** admin can build each participant's annual schedule (which activity and room at which time of day), and any user can open a participant and see their individual schedule.
- **Change ID:** annual-schedule
- **PRD refs:** FR-007, FR-018
- **Prerequisites:** S-01
- **Parallel with:** S-02, S-07, S-08, S-09, F-02
- **Blockers:** —
- **Unknowns:**
  - What shape does the annual schedule take — one weekly pattern per participant for the whole year, or does it vary by date (holidays, closures, term changes)? At what time granularity? Natalia's current paper schedule is the best source. — Owner: user (with Natalia). Block: yes. **Resolved (S-03):** a group rotation per `schedule.docx` (2026). Participants belong to groups (I A … III B); each week every group spends the whole week in one workshop, cycling through the chosen workshops over 6 weeks (editable). The admin sets the current week by hand, with a reminder from Monday; specialists are not in the plan.
- **Risk:** The schedule is where every participant's day starts (PRD Business Logic), so a wrong shape here forces rework of S-04, S-05 and S-10; resolving its shape first is cheaper than guessing.
- **Status:** done

### S-04: Workshop attendance

- **Outcome:** caregiver opens their workshop, sees the participants currently there with a count, and marks attendance for them.
- **Change ID:** workshop-attendance
- **PRD refs:** FR-008, FR-009
- **Prerequisites:** S-02, S-03
- **Parallel with:** S-07, S-08, S-09, F-02
- **Blockers:** —
- **Unknowns:**
  - What does a workshop list show for a participant with no schedule entry at the current time (e.g. before opening hours)? — Owner: user. Block: no. Note from S-03: the day's starting location is the participant's group's workshop in the current rotation week; a participant without a group, or a group without a workshop that week, has none. **Resolved (S-04):** listed nowhere and cannot be marked; the admin dashboard warns how many participants have no workshop this week.
  - Two caregivers (Karolina Stróżak, Beata Banasiak) each run two workshops (Zajęcia praktyczne and Pracownia kulinarna), but S-02 gives a caregiver one workshop: which one does `/workshop` open for them, or should a caregiver have several? — Owner: user (with Natalia). Block: no. **Resolved (S-04):** `/workshop` opens their assigned workshop, and a switcher opens any active workshop.
- **Notes for later slices:** S-05 replaces the 10 s polling with Realtime and adds the "u specjalisty" chip and "Wrócił". S-06 relaxes the today-only rule for queued marks and keeps `send(mark)` in `AttendanceList` as the queue seam. S-10 is unblocked: count `status = 'present'` rows per participant per month; every stored `room_id` is the own workshop by construction.
- **Risk:** First implementation of the location rule (schedule, overridden by the latest move); it must be correct before moves are layered on top of it.
- **Status:** done

### S-05: Live participant moves (north star)

- **Outcome:** caregiver moves a participant to another room (e.g. "Psychologist"); the participant leaves the workshop list and appears in the new room for every user, including the all-participants overview, within 5 seconds.
- **Change ID:** live-participant-moves
- **PRD refs:** US-01, FR-010, FR-011, NFR (5 s sync)
- **Prerequisites:** S-04, F-02
- **Parallel with:** S-07, S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:**
  - Who moves a participant back from a specialist room — the specialist, the original workshop's caregiver, or anyone? — Owner: user (with Natalia). Block: no. Note from S-03: physiotherapy and psychology run daily by appointment ("według ich dziennika"), outside the rotation plan, so every specialist visit is a move. **Resolved (S-05):** anyone, from the workshop list or the all-participants overview ("Wrócił" brings the participant back to the plan).
- **Notes for later slices:** S-06 puts the offline queue behind `send` and `sendMove` in `AttendanceList` and `LocationList`. Moves are an append-only log (`participant_moves`); the newest row by `id` (arrival at the server) wins, so if S-06 decides on device time it adds a `device_moved_at` column and orders by that. The live screens use Realtime events only as a signal to refetch, with a 30 s poll as a safety net; CI runs Realtime.
- **Risk:** Live updates to every connected device are the first real-time path in the app; verify the 5 s bound on facility tablets via F-02, not only on a desktop.
- **Status:** done

### S-06: Offline-safe marks and moves

- **Outcome:** caregiver keeps marking attendance and moving participants while the connection drops; nothing is lost, and other users see the changes once the connection returns.
- **Change ID:** offline-safe-marks-and-moves
- **PRD refs:** FR-009, FR-010, NFR (offline)
- **Prerequisites:** S-05
- **Parallel with:** S-07, S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:**
  - When two caregivers record conflicting moves for the same participant while offline, which counts as "the latest move" — the time it was recorded on the device or the time it reached the server? — Owner: user. Block: no.
- **Risk:** The hardest technical promise in the PRD and a hard product rule; placed straight after the north star because `quality` is the goal and the facility's mobile connection is known to be unstable.
- **Status:** done

### S-07: Decision and plan-evaluation reminders

- **Outcome:** admin is notified in the app and by email one month before a participant's decision expires or six-monthly plan evaluation is due, and again one week before if the date has not been renewed or updated; entering a new date restarts the reminders.
- **Change ID:** deadline-reminders
- **PRD refs:** FR-012, FR-013
- **Prerequisites:** S-01, S-02
- **Parallel with:** S-03, S-04, S-05, S-06, S-09, S-10
- **Blockers:** —
- **Unknowns:**
  - If a decision or evaluation date is entered less than a month before it falls due, is the one-month reminder sent immediately or skipped? — Owner: user (with Natalia). Block: no.
- **Risk:** Introduces scheduled background work and in-app notifications; "zero renewals missed" means a reminder that silently fails to send is a product failure, so sends must be checkable.
- **Status:** done

### S-08: Shared calendar

- **Outcome:** admin can create calendar events; every user can view the shared calendar and is notified in the app and by email when a new event is added.
- **Change ID:** shared-calendar
- **PRD refs:** FR-014, FR-015
- **Prerequisites:** S-07
- **Parallel with:** S-03, S-04, S-05, S-06, S-09, S-10
- **Blockers:** —
- **Unknowns:**
  - Can the admin edit or delete events after creating them, and are users notified of those changes? — Owner: user. Block: no.
- **Risk:** Sequenced after S-07 so it reuses the in-app and email notifications rather than inventing a second mechanism; it supports the secondary success criterion only.
- **Status:** done

### S-09: Password reset

- **Outcome:** admin can reset any user's password, and the new password is sent to that user's chosen email.
- **Change ID:** password-reset
- **PRD refs:** FR-002
- **Prerequisites:** S-02
- **Parallel with:** S-03, S-04, S-05, S-06, S-07, S-08, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Also the PRD's only answer to a lost phone or a departing caregiver, so a reset must end the user's existing sessions, not only change the password. Ended sessions come back from `getUser()` as 4xx `AuthApiError`s (`session_not_found`, `refresh_token_not_found`), which `src/middleware.ts` currently logs as `get_user_failed`; treat them as expected sign-outs and stop logging them (F-02 impl-review F5).
- **Status:** done

### S-10: Monthly attendance totals

- **Outcome:** admin sees the number of attended days per participant for each month, where a day counts only when the participant was marked present in their own workshop.
- **Change ID:** monthly-attendance-totals
- **PRD refs:** FR-016
- **Prerequisites:** S-04
- **Parallel with:** S-05, S-06, S-07, S-08, S-09
- **Blockers:** —
- **Unknowns:**
  - What is a participant's "own workshop"? See Open Roadmap Question 1. — Owner: user (with Natalia). Block: yes. **Answered (S-03):** the group's workshop in that week of the rotation. S-10 is unblocked once S-04 records the room each attendance mark is made in.
- **Risk:** The total feeds reports checked against paper records, so the counting rule has to be defined before it is built; marks delivered late by S-06 must still count on the day they were recorded.
- **Status:** done

## Backlog Handoff

| Roadmap ID | Change ID                    | Suggested issue title                                              | Ready for `/10x-plan` | Notes                                      |
| ---------- | ---------------------------- | ------------------------------------------------------------------ | --------------------- | ------------------------------------------ |
| F-01       | admin-only-access            | Remove public sign-up and add admin/caregiver roles                | yes                   | Run `/10x-plan admin-only-access`          |
| F-02       | production-deploy-pipeline   | Deploy main to production with server error visibility             | yes                   | Run `/10x-plan production-deploy-pipeline` |
| S-01       | rooms-and-participant-roster | Admin manages rooms and participant roster                         | no                    | Needs F-01                                 |
| S-02       | caregiver-accounts           | Admin creates caregiver accounts and assigns workshops             | no                    | Needs F-01, S-01                           |
| S-03       | annual-schedule              | Admin builds annual schedules; users view a participant's schedule | no                    | Blocked: schedule shape unresolved         |
| S-04       | workshop-attendance          | Caregiver sees their workshop and marks attendance                 | no                    | Needs S-02, S-03                           |
| S-05       | live-participant-moves       | Caregiver moves a participant; everyone sees it within 5 s         | no                    | North star; needs S-04, F-02               |
| S-06       | offline-safe-marks-and-moves | Attendance marks and moves survive connection drops                | no                    | Needs S-05                                 |
| S-07       | deadline-reminders           | Remind admin before decisions and plan evaluations fall due        | no                    | Needs S-01, S-02                           |
| S-08       | shared-calendar              | Shared calendar with new-event notifications                       | no                    | Needs S-07                                 |
| S-09       | password-reset               | Admin resets a user's password                                     | no                    | Needs S-02                                 |
| S-10       | monthly-attendance-totals    | Monthly attended-day totals per participant                        | no                    | Blocked: "own workshop" undefined          |

## Open Roadmap Questions

1. **What is a participant's "own workshop"?** The PRD's attendance rule counts a day only when the participant was marked present "in their own workshop", but participant records hold only names and dates. Is it the workshop the schedule places them in for that day, or a fixed home workshop recorded elsewhere? — Owner: user (with Natalia). Block: S-10; the answer may also add a field to S-03's schedule. Update 2026-10-24: S-01 added an optional fixed home workshop per participant (`participants.home_room_id`, workshops only), matching the design's per-workshop totals. If Natalia confirms "own workshop" means that home workshop, S-10 is unblocked; if it means the day's scheduled workshop, the field stays a default and S-10 waits for S-03. **Answered 2026-10-25 (S-03):** "own workshop" is the participant's group's workshop in that week of the rotation (`schedule.docx`); `home_room_id` is deprecated. S-10 needs S-04 to record the room each mark is made in.

The PRD has no open questions (all resolved during shaping on 2026-10-23).

## Parked

- **Printing attendance for the paper record (FR-017)** — Why parked: nice-to-have in the PRD, and `time` is the main constraint; revisit once S-10 lands, since printing would reuse its totals.
- **Account deactivation** — Why parked: PRD Access Control judged it redundant; password reset (S-09) covers a lost phone or a departing caregiver.
- **Multi-facility support** — Why parked: PRD Non-Goals; one facility only.
- **Extra participant personal data** — Why parked: PRD Non-Goals; names plus decision and plan dates only.
- **Native mobile app** — Why parked: PRD Non-Goals; web only.
- **Individual plan documents** — Why parked: PRD Non-Goals; "individual plan" means the schedule only (S-03).
- **Participant or family access** — Why parked: PRD Non-Goals; staff only.

## Milestone History

- **M-1: SDS first release** (`sds-first-release`) — closed 2026-10-25. All foundations and slices (F-01 to S-10) delivered and archived.

## Done

(Empty on first generation. `/10x-archive` appends entries here.)

- **F-01: (foundation) public sign-up is removed end to end, Natalia's single admin account exists, and every user carries an admin or caregiver role that database access policies and the route guard can check.** — Archived 2026-10-23 → `context/archive/2026-10-23-admin-only-access/`. Lesson: —.
- **F-02: (foundation) a merge to main deploys the app to a production environment backed by a production database, and server-side errors are visible to the developer.** — Archived 2026-10-24 → `context/archive/2026-10-23-production-deploy-pipeline/`. Lesson: —.
- **S-01: admin can manage the list of rooms (workshops and specialists such as the psychologist) and add and edit participants with first and last name, decision dates and plan evaluation dates.** — Archived 2026-10-24 → `context/archive/2026-10-24-rooms-and-participant-roster/`. Lesson: —.
- **S-02: admin can create a caregiver account with the password sent to the caregiver's chosen email and assign them to a workshop; the caregiver logs in and opens straight into that workshop.** — Archived 2026-10-24 → `context/archive/2026-10-24-caregiver-accounts/`. Lesson: —.
- **S-03: admin can build each participant's annual schedule (which activity and room at which time of day), and any user can open a participant and see their individual schedule.** — Archived 2026-10-25 → `context/archive/2026-10-24-annual-schedule/`. Lesson: —.
- **S-04: caregiver opens their workshop, sees the participants currently there with a count, and marks attendance for them.** — Archived 2026-10-25 → `context/archive/2026-10-25-workshop-attendance/`. Lesson: —.
- **S-05: caregiver moves a participant to another room (e.g. "Psychologist"); the participant leaves the workshop list and appears in the new room for every user, including the all-participants overview, within 5 seconds.** — Archived 2026-10-25 → `context/archive/2026-10-25-live-participant-moves/`. Lesson: —.
- **S-06: caregiver keeps marking attendance and moving participants while the connection drops; nothing is lost, and other users see the changes once the connection returns.** — Archived 2026-10-25 → `context/archive/2026-10-25-offline-safe-marks-and-moves/`. Lesson: —.
- **S-07: admin is notified in the app and by email one month before a participant's decision expires or six-monthly plan evaluation is due, and again one week before if the date has not been renewed or updated; entering a new date restarts the reminders.** — Archived 2026-10-25 → `context/archive/2026-10-25-deadline-reminders/`. Lesson: —.
- **S-08: admin can create calendar events; every user can view the shared calendar and is notified in the app and by email when a new event is added.** — Archived 2026-10-25 → `context/archive/2026-10-25-shared-calendar/`. Lesson: —.
- **S-09: admin can reset any user's password, and the new password is sent to that user's chosen email.** — Archived 2026-10-25 → `context/archive/2026-10-25-password-reset/`. Lesson: —.
- **S-10: admin sees the number of attended days per participant for each month, where a day counts only when the participant was marked present in their own workshop.** — Archived 2026-10-25 → `context/archive/2026-10-25-monthly-attendance-totals/`. Lesson: —.
