---
project: "SDS"
version: 1
status: draft
created: 2026-10-23
context_type: greenfield
product_type: web-app
target_scale:
  users: small
  qps: low
  data_volume: small
timeline_budget:
  mvp_weeks: 8
  hard_deadline: 2026-12-31
  after_hours_only: false
---

# SDS — Product Requirements

## Vision & Problem Statement

The manager runs a day-support facility. During the day, participants move between workshops and specialists (e.g. psychologist, physiotherapist), and staff have to go looking for them; the manager needs an overview of where every participant is at any moment. Alongside this, decision deadlines are missed despite color-coding in the current database, event information gets passed around in a Messenger group, and monthly attendance for reports is counted by hand.

Existing tools don't fit because they record attendance once per day and don't follow a participant moving between rooms during the day, and because signatures and attendance records must stay on paper (inspected by the Małopolska regional office) — so the app has to work alongside paper and print, not replace it.

## User & Persona

**Primary: the manager of a day-support facility (administrator).** Needs an at-a-glance overview of where each participant is, owns participant data, the calendar, decision deadlines, and the monthly attendance report.

### Secondary persona

**Caregivers / workshop staff.** Use tablets or phones in their workshops to see how many participants they have and mark attendance; view the shared calendar.

## Success Criteria

### Primary

- For a full month, caregivers find any participant's location in the app instead of searching the building.
- Zero decision renewals missed after go-live.
- Every workshop marks attendance in the app every day for a month.

### Secondary

- Event information is read from the shared calendar instead of the Messenger group.

### Guardrails

- Marking attendance still works on the facility's unstable mobile-network internet connection.
- Marking or moving a participant takes a couple of taps on a phone or tablet.

## User Stories

### US-01: Caregiver moves a participant to the psychologist

- **Given** a caregiver logged in on a tablet, assigned to Workshop A, with participant X marked present
- **When** they move X to "Psychologist"
- **Then** X leaves Workshop A's list and appears under "Psychologist" for every user, including the manager's overview

## Functional Requirements

### Accounts

- FR-001: Admin can create a caregiver account; the password is sent to the email address the caregiver chose. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-002: Admin can reset a user's password; the new password is sent to the user's chosen email. Priority: must-have
  > Socrates: Counter-argument considered: "resetting the password already locks out a lost phone; deactivate is redundant." Resolution: accepted; FR narrowed to password reset only.
- FR-003: User can log in with email and password. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-004: Admin can assign each caregiver to their workshop, so the caregiver opens straight into it. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.

### Participants & rooms

- FR-005: Admin can manage the list of rooms (workshops and specialists, e.g. psychologist, physiotherapist) that participants can be in. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-006: Admin can add and edit participants (first and last name, decision dates, plan evaluation dates). Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.

### Annual schedule

- FR-007: Admin can create an annual schedule assigning each participant to activities / rooms during the day. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-018: Caregiver can open a participant and see their individual schedule (what they do and where, during the day). Only the admin can create or edit it. Priority: must-have
  > Added 2026-10-23 after shaping: "individual plan" in the app means the participant's schedule only — no goals, assessments or notes.

### Who is where

- FR-008: Caregiver can see the participants currently in their workshop, with a count. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-009: Caregiver can mark attendance for participants in their workshop. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-010: Caregiver can move a participant to another room; the list updates for everyone. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-011: Any user can see a list of all participants and their current location. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.

### Reminders

- FR-012: Admin is notified in the app and by email one month before a participant's decision expires, and again a week before if it has not been renewed. Priority: must-have
  > Socrates: Counter-argument considered: "email may get buried, as the color codes were." Resolution: revised; notify both in-app and by email.
- FR-013: Admin is notified in the app and by email one month before a participant's six-monthly plan evaluation is due, and again a week before if the evaluation date has not been updated. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.

### Calendar

- FR-014: Admin can create calendar events. Priority: must-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.
- FR-015: Any user can view the shared calendar and is notified in the app and by email when a new event is added. Priority: must-have
  > Socrates: Counter-argument considered: "without a notification, caregivers won't open the calendar and will keep using Messenger." Resolution: revised; add in-app and email notification of new events.

### Reporting

- FR-016: Admin can see the monthly attendance total per participant. Priority: must-have
  > Socrates: Counter-argument considered: "monthly reports are a recurring pain; once attendance is captured the total is cheap and high-value." Resolution: promoted to must-have.
- FR-017: Admin can print attendance for the paper record. Priority: nice-to-have
  > Socrates: Challenge considered; no counter-argument raised. Stands as written.

## Non-Functional Requirements

- A move recorded by one caregiver appears on every other online user's list within 5 seconds.
- Attendance marks and moves recorded while the internet connection drops are never lost, and become visible to others once the connection returns.
- The app is usable in current mobile browsers on iOS and Android phones and tablets (the facility has a mix of both), and in desktop browsers.

## Business Logic

Each participant's current location starts each day from their schedule and is overridden by the latest move a caregiver records, so the overview always shows where every participant actually is.

Inputs: the annual schedule (where each participant is expected to be during the day), the list of rooms, and the attendance marks and moves caregivers record. Output: a resolved current location for every participant, visible to all users, and a per-workshop list with a count.

Deadline escalation: from a decision's end date the app notifies the manager (in the app and by email) one month before expiry, and again one week before if it has not been renewed. Renewal = the manager enters a new end date; reminders then restart from the new date. Six-monthly plan evaluations follow the same escalation: one month before, then one week before if the evaluation date has not been updated.

Monthly attendance: the app totals each participant's attended days per month; a day counts as attended only when the participant was marked present in their own workshop.

## Access Control

Login required. No self sign-up: the administrator creates every account, and the user receives a password at the email address of their choice (private or work).

Roles:

| Capability                                             | Admin (single admin) | Caregiver |
| ------------------------------------------------------ | -------------------- | --------- |
| View all participants and their current location       | ✓                    | ✓         |
| Mark attendance in their workshop                      | ✓                    | ✓         |
| Move a participant to another room (e.g. psychologist) | ✓                    | ✓         |
| View a participant's individual schedule               | ✓                    | ✓         |
| Create / edit individual schedules                     | ✓                    | —         |
| View shared calendar                                   | ✓                    | ✓         |
| Create calendar events                                 | ✓                    | —         |
| Add / edit participant details                         | ✓                    | —         |
| Create accounts, reset passwords                       | ✓                    | —         |

When a caregiver leaves or loses their phone, the admin resets the password (a new one is sent to the chosen email); a separate deactivate action was judged redundant.

## Non-Goals

- **No multi-facility support.** One facility only; supporting several would need separate rooms, staff and admin per facility.
- **No extra personal data.** Participants are stored by first and last name plus decision and plan dates only; no health, address or contact data.
- **No native mobile app.** Web only; no App Store / Google Play release.
- **No individual plan documents.** "Individual plan" in the app is the participant's schedule only; written plan content (goals, assessments, notes) stays outside the app.
- **No participant or family access.** Only staff (admin and caregivers) use the app.

## Open Questions

None open at time of writing. Resolved during shaping (2026-10-23):

- Plan evaluation reminder timing → same escalation as decisions (FR-013).
- GDPR → no specific requirements beyond the data-minimisation decision (names + decision/plan dates only; see Non-Goals).
- Facility devices → a mix of iOS and Android.
