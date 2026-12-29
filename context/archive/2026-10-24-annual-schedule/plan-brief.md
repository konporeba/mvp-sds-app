# Annual Schedule (Group Rotation) — Plan Brief

> Full plan: `context/changes/annual-schedule/plan.md`

## What & Why

This is roadmap S-03 (FR-007, FR-018). ŚDS plans its year as a rotation (`schedule.docx`, 2026). Six groups each spend a whole week in one of six workshops, and over a 6-week cycle every group visits every workshop. The manager needs to enter this plan and say which week it is, and every user needs to open a participant and see their schedule. S-04's "where is everyone right now" starts from this.

## Starting Point

S-01 built rooms and participants. Each participant has an optional fixed "home workshop", which the real plan contradicts: a participant's workshop changes every week. Caregivers have no participant pages yet. Each caregiver has exactly one workshop (S-02).

## Desired End State

- The manager manages groups and assigns each participant to one.
- She edits the plan as a grid, laid out like the document: weeks are rows, workshops are columns, and each cell holds a group.
- She sets the current week by hand. If she hasn't set it since Monday, she sees a reminder.
- Every user can list participants with their group and this week's workshop, and can open a participant to see their whole rotation.

## Key Decisions Made

| Decision                | Choice                                                                               | Why (1 sentence)                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Schedule shape          | Group rotation by week, no time of day                                               | That is how the facility's real plan works (`schedule.docx`).                    |
| Which week is it?       | The manager sets it by hand                                                          | Her choice. It also handles closures: she simply doesn't move the week on.       |
| Forgotten week          | A reminder from Monday (Warsaw time), with no automatic change                       | Keeps the manual model but makes a stale week visible.                           |
| Groups                  | Admin-managed, one per participant, "Bez grupy" allowed                              | Matches the document and survives regrouping.                                    |
| Home workshop           | Replaced by the group; the column is kept but unused                                 | One source of truth; it can be dropped later because migrations only add things. |
| Specialists             | Not in the plan; handled as moves in S-05                                            | Their sessions come from their own diary.                                        |
| Grid rules              | A group at most once per week; empty cells allowed, with warnings                    | Blocks the ambiguity that matters without forcing a perfect grid.                |
| Columns                 | The manager picks and orders the workshops; a workshop in the plan can't be archived | Same "in use" rule S-01 applies to rooms.                                        |
| Over time               | One plan, edited in place                                                            | Nothing needs past plans (S-04 needs today; attendance will record its room).    |
| Cycle length            | Editable, starting at 6 weeks                                                        | Survives a 7th group or workshop without code.                                   |
| Caregiver view          | `/participants` list plus a per-participant schedule page                            | Satisfies FR-018 and seeds S-05's overview.                                      |
| Two-workshop caregivers | Recorded for S-04, not solved here                                                   | S-03 doesn't touch accounts.                                                     |

## Scope

**In scope:**

- Database: groups, a group per participant, the rotation weeks, columns and cells, and the current week with RLS and pgTAP.
- Admin pages: `/admin/groups` and `/admin/schedule` (grid, columns, weeks, current week, reminder).
- A group select on the participant form in place of the home workshop.
- Read pages for every user: `/participants` and `/participants/[id]`.
- Smoke, docs and roadmap updates.

**Out of scope:**

- Specialist or time-of-day entries.
- Computing the week from dates, skipping closures, dated exceptions or versioned plans.
- Automatically moving the week on.
- Attendance, counts or moves (S-04, S-05).
- Multiple workshops per caregiver.
- Dropping `home_room_id` (a later cleanup).
- Staff names anywhere in the app.
- Committing `schedule.docx`.

## Architecture / Approach

There are five new tables:

- `participant_groups`;
- `participants.group_id`;
- `rotation_weeks` (1…N, kept contiguous);
- `rotation_workshops` (the ordered columns, active workshops only);
- `rotation_slots` (week × room → group, unique per week and group);
- a single-row `rotation_state` (current week and when it was set).

Multi-row writes go through `security invoker` RPCs (save the grid, set the columns, save a participant with group), so RLS still applies and a swap never breaks the uniqueness rule. Pure helpers in `src/lib/rotation.ts` compute Roman week labels, each group's workshop and the stale-week rule (Monday 00:00 in Europe/Warsaw). Pages follow the existing admin CRUD pattern.

## Phases at a Glance

| Phase             | What it delivers                                                   | Key risk                                                                                                 |
| ----------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| 1. Database       | Tables, rules, RPCs, RLS, pgTAP                                    | Breaking the running code during the deploy window (avoided by adding, not changing, `save_participant`) |
| 2. Server         | Types, schemas, services, rotation helpers                         | Off-by-one at the Warsaw Monday boundary                                                                 |
| 3. Admin screens  | Groups, grid editor, week selector and reminder, participant group | The grid is usable at phone width                                                                        |
| 4. Read pages     | `/participants` list and schedule page for all users               | Showing "—" clearly when no week or group is set                                                         |
| 5. Smoke and docs | HTTP coverage, docs, roadmap answers                               | The smoke run must leave an existing local plan untouched                                                |

**Prerequisites:** S-01 and S-02 are done (both merged). `schedule.docx` is available for entering the real plan.
**Estimated effort:** about 3–4 sessions across 5 phases.

## Open Risks & Assumptions

- Whether a closure week pauses the rotation is still open, but the hand-set week handles either answer without code.
- Every therapist runs a workshop room (six rooms of kind workshop). The admin may need to create Zajęcia komputerowe and the others before entering the grid.
- "Own workshop" for S-10 is assumed to be the group's workshop that week. This holds only if S-04 records the room where attendance is marked.
- Two caregivers run two workshops each. S-04 has to decide which one `/workshop` opens for them.

## Success Criteria (Summary)

- The manager enters the real 2026 plan from `schedule.docx` and it reads back exactly as the document.
- After she sets the week, any caregiver opening a participant sees the right workshop for this week and the whole rotation.
- A forgotten week shows a reminder from Monday, and a workshop in the plan can't be archived by accident.
