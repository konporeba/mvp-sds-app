# How it is built

[← Back to the README](../README.md)

One Astro app on Cloudflare Workers, with its data and rules in Supabase. React is used only where a screen has to react to taps.

## From a tap to every screen

```mermaid
sequenceDiagram
  actor A as Caregiver
  participant Q as Queue on the device
  participant W as App on Cloudflare
  participant DB as Postgres
  participant B as Other screens
  A->>Q: Tap, with its time
  Q-->>A: Shown at once
  Q->>W: Sent in order, when online
  W->>DB: Saved as the signed-in person
  Note over DB: Rules checked,<br>the newest tap wins
  DB-->>B: Something changed
  B->>W: Fetch the list again
```

## Decisions worth knowing

- **The database is the security boundary.** Every table has row-level security. Attendance is written only through database functions that check who is asking, and the access rules have tests of their own.
- **The queue comes first, also online.** There is one path for every tap, so offline is not a special case that rots.
- **Live events are only a signal.** The screen does not use what is in them. It fetches the list again, so it can never show something the person may not see, and a slow check in the background covers a lost connection.
- **A move is a new row, never a change.** Where someone is comes from the newest move of the day, or else from the plan. `src/lib/location.ts` is the only place that works it out.
- **The current week is counted, not stored.** It is worked out from one known Monday, so nobody has to remember to switch it.
- **Jobs in the background can be seen.** Each run of the reminders leaves a mark in the database, and the dashboard complains when the marks stop.
- **The database changes before the code.** New migrations go live first, so each has to work with the version that is still running.
- **The master key has one door.** In the app, the key that bypasses the rules is read in one file, and the linter refuses any other use of it.
- **One centre only.** There is no support for several centres, on purpose.

All the rules, in full detail, are in [AGENTS.md](../AGENTS.md).

## Pages

| Route           | Description                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `/`             | Signed in: caregivers to `/workshop`, the admin to `/dashboard`; else sign-in                                                |
| `/auth/signin`  | Email/password sign-in form; afterwards the same redirect as `/`                                                             |
| `/dashboard`    | Signed-in users (redirects to `/auth/signin` if unauthenticated)                                                             |
| `/workshop`     | The caregiver's own workshop; the admin is redirected to `/dashboard`                                                        |
| `/participants` | Signed-in users: participants with their group and this week's workshop; `/participants/[id]` shows a participant's rotation |
| `/admin`        | Admin only; caregivers are redirected to `/dashboard`, `/api/admin/*` returns 403                                            |

Route protection is handled in `src/middleware.ts`: `PROTECTED_ROUTES` require a signed-in user with a role, `ADMIN_ROUTES` require the admin. A signed-in user without a profile is signed out.

`src/middleware.ts` guards them: `PROTECTED_ROUTES` need a signed-in user with a role, and `ADMIN_ROUTES` need the admin. Someone signed in without a profile is signed out.

## Where things are

| Part                                          | Where                                                               |
| --------------------------------------------- | ------------------------------------------------------------------- |
| Pages and endpoints                           | `src/pages/`, `src/pages/api/`                                      |
| Attendance and moves                          | `src/components/attendance/`                                        |
| The manager's screens                         | `src/components/admin/`                                             |
| Rules and calculations, with their unit tests | `src/lib/`                                                          |
| Reading and writing data                      | `src/lib/services/`                                                 |
| Queue for offline use                         | `src/lib/offline-queue.ts`, `src/components/hooks/useWriteQueue.ts` |
| Live updates                                  | `src/components/hooks/useLiveSync.ts`                               |
| Opening screens offline                       | `public/sw.js`                                                      |
| Start of the server, and the timer            | `src/worker.ts`                                                     |
| Reminders and emails                          | `src/lib/services/reminder-job.ts`, `src/lib/email.ts`              |
| Tables, access rules and functions            | `supabase/migrations/`                                              |
| Tests of the access rules                     | `supabase/tests/database/`                                          |
| Smoke test and admin account                  | `scripts/`                                                          |
| Requirements, roadmap and plans               | `context/`                                                          |

## Words used in the code

| Word         | Meaning                                                                                                               |
| ------------ | --------------------------------------------------------------------------------------------------------------------- |
| Participant  | A person who attends the centre                                                                                       |
| Caregiver    | A member of staff                                                                                                     |
| Room         | Any place someone can be: a workshop, a specialist, the general hall, or an activity outside                          |
| Own workshop | The workshop where the participant's group is this week; `participants.home_room_id` is an older idea and is not used |
| Mark         | One person's attendance on one day                                                                                    |
| Move         | Sending someone to another room, or back to the plan                                                                  |
