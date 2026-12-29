# Shared Calendar — Plan Brief

> Full plan: `context/changes/shared-calendar/plan.md`

## What & Why

The admin creates calendar events and every user sees them in one shared calendar (PRD FR-014, FR-015). A new event, or a changed date or time, is announced in the app and by email so staff stop relying on the Messenger group.

## Starting Point

There is no calendar yet. The app already has an admin CRUD pattern (rooms), `sendEmail`, every account's address in `profiles.email`, and dashboard cards (S-07).

## Desired End State

The manager manages events at `/admin/calendar` and sees whether the email went out. Everyone else has a "Kalendarz" page (upcoming events by day, plus the last 30 days), a dot in the navigation and a dashboard card for new events.

## Key Decisions Made

| Decision       | Choice                                                                                                 | Why                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Event shape    | Title, date, optional start/end time, optional note                                                    | Covers real announcements without time-zone or range logic |
| Edit / delete  | Admin only; a changed date or time announces again, title/note edits and deletes do not                | Staff never act on a stale time, no noise for typos        |
| View           | Agenda list grouped by day, upcoming first, last 30 days under "Starsze"                               | Reads well on phones and tablets                           |
| Past dates     | Saved but not announced                                                                                | No email about history                                     |
| In-app "new"   | One `seen_at` per user; announced after it = new                                                       | Tiny table, works for edits                                |
| Email          | Sent in the saving request, one message per account except the author; status and resend for the admin | No new cron or service-role surface                        |
| Announce rules | A database trigger sets `announced_at`                                                                 | No client can fake or skip an announcement                 |

## Scope

**In scope:** event table and RLS, announce rules, admin screens, user agenda, dot and dashboard card, email, smoke, docs.
**Out of scope:** multi-day or recurring events, month grid, automatic email retry, per-event read state, offline calendar.

## Architecture / Approach

`calendar_events` (admin writes, all read) with a trigger that stamps `announced_at`/`announced_by`; `calendar_seen` per user; view `new_calendar_events`. Admin routes save, then email the recipients with the admin's own session and record the outcome. `/calendar` reads the agenda and then marks the user as having seen it.

## Phases at a Glance

| Phase                  | What it delivers                         | Key risk                                |
| ---------------------- | ---------------------------------------- | --------------------------------------- |
| 1. Database            | Tables, trigger, view, pgTAP             | Announce rules for edits and past dates |
| 2. Server              | Schema, service, notifier, admin routes  | Email failure handling and resend       |
| 3. Admin screens       | `/admin/calendar`                        | Form and status clarity                 |
| 4. User calendar       | Agenda, dot, dashboard card              | "Seen" semantics, new accounts          |
| 5. Smoke, docs, device | Smoke with Mailpit, README, device check | Production email delivery               |

**Prerequisites:** S-07 done. **Estimated effort:** ~3 sessions across 5 phases.

## Open Risks & Assumptions

- Sending in the request makes a save as slow as the slowest recipient (10 s cap); fine for a handful of accounts.
- A resend emails everyone again.
- Accounts without an email address get the in-app marker only.

## Success Criteria (Summary)

- An event created by the admin reaches every other account by email and shows as new until they open the calendar.
- A changed time announces again; a typo fix or a past date does not.
- pgTAP, Vitest and smoke pass; a real caregiver inbox receives the email in production.
