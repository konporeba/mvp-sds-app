# Features

[← Back to the README](../README.md)

**Every day:** [Attendance](#attendance) · [Who is where](#who-is-where) · [Offline](#offline) · [Hours](#hours)

**For the manager:** [Dashboard](#dashboard) · [Deadline reminders](#deadline-reminders) · [Monthly attendance](#monthly-attendance) · [Group rotation](#group-rotation)

**For everyone:** [Shared calendar](#shared-calendar) · [Accounts](#accounts) · [Guided tours](#guided-tours)

The app is in Polish. The Polish names of screens and buttons are given in brackets.

## Attendance

<img src="images/phone-attendance.webp" width="300" alt="The attendance list on a phone">

The day starts in the general hall (_Sala Ogólna_), where everyone is on one list:

- **✓ or ✕** for each person. ✕ asks for a reason: sick leave (_Chorobowe_), excused (_Usprawiedliwione_) or other (_Inne_).
- **"Everyone else is present"** (_Pozostali obecni_) marks all who are left.
- **The ring** shows how many are here, with the numbers of absent, moved and still unchecked below it.

Each workshop has the same screen for its own people. A caregiver's own workshop comes first.

A mark always counts for the person's own workshop, also when they spend the day somewhere else.

## Who is where

![All participants with the room each of them is in now](images/participants.webp)

The list (_Uczestnicy_) shows where each person is now, and can be filtered by room. The place is worked out in this order:

1. **Absent** beats everything.
2. **The newest move today**, for example to the psychologist or the pool.
3. **The group's workshop** this week.

To move someone (_Przenieś_), choose a specialist, an activity outside the centre or another workshop. To end the move, press _Wrócił_ ("came back"). Other screens follow within seconds. If the live connection fails, they check again every few seconds on their own.

Moves are never overwritten: each is a new line in a log, so two people moving someone at the same moment do no harm.

## Offline

<img src="images/phone-offline.webp" width="300" alt="Offline: 4 changes are saved on the device and waiting to be sent">

Attendance and moves work without a connection.

- Every tap is stored on the device with its time, then sent in order when the connection returns.
- The screen says how many changes are waiting, and when all of them are saved (_Wszystko zapisane_).
- **When devices disagree, the newest tap wins.** A device whose clock runs ahead cannot cheat: a time in the future counts as now.
- Taps older than three days are refused. Refused changes are listed (_Nie zapisano_) until you dismiss them.
- After one visit online, the attendance and participant screens open offline too.

Changes are sent only while the app is open. Signing out clears the saved screens and keeps the changes that are waiting.

## Hours

The manager sets when activities start and end on each weekday: for one room, for all workshops, or for the whole centre, such as lunch. The attendance screen then shows what is on now (_Teraz_) and what is next (_Następnie_).

## Dashboard

![The manager's dashboard](images/dashboard.webp)

The whole centre on one page (_Pulpit_):

- present, absent, unchecked and moved today
- what needs attention, with the most urgent first and a link to where it is fixed
- each workshop with its group, its caregiver and how much is checked
- the next two working weeks in the calendar

A caregiver has a simpler page with the next events.

## Deadline reminders

Each person has a decision with an end date and a date for the next evaluation of their plan. The manager is reminded on the dashboard and by email:

- **one month before**
- **one week before**, if the date is still the same

A new date starts the reminders again. When a date is entered late, only the latest reminder is sent. A date in the past is shown as expired (_wygasła_).

The check runs every 6 hours, and emails that failed are tried again. If no check has finished for 36 hours, the dashboard warns that reminders are not working.

## Monthly attendance

![Attendance for a month](images/attendance.webp)

The page (_Frekwencja_) counts the days present and absent for each person in a month, by group, with the reasons.

In the calendar at the top, a tick means a complete day, a number shows how many people are unchecked, and yellow is a day that nobody checked. Open a day to correct it. The current and the previous month can be corrected.

## Group rotation

![The plan: weeks as rows, workshops as columns, a group in every cell](images/plan.webp)

Everyone belongs to a group, and each group spends a whole week in one workshop. In the plan (_Plan zajęć_), rows are weeks, columns are workshops, and every cell is a group. It can be filled in automatically and then adjusted.

- **The week moves on by itself every Monday,** and starts again after the last one.
- It keeps counting when the centre is closed. If a break should shift the plan, the manager corrects the week by hand.
- Specialists are not in the plan. Visits to them are recorded as moves.

## Shared calendar

![The calendar for January with an event open beside it](images/calendar.webp)

The manager adds events, and everyone sees them. News goes out for a new event and for a changed date or time: a dot on the calendar and a card on the dashboard for caregivers, and an email to everyone else with an account. Changing only the title or note, deleting, or adding something in the past sends nothing.

The manager sees whether the emails went out, and can send them again.

## Accounts

There is one manager (_Administrator_) and any number of caregivers (_Pracownik_). Nobody can sign up on their own.

|                                               | Manager | Caregiver |
| --------------------------------------------- | :-----: | :-------: |
| See everyone and where they are               |   ✅    |    ✅     |
| Take attendance and move people               |   ✅    |    ✅     |
| See the calendar                              |   ✅    |    ✅     |
| Correct attendance of past days               |   ✅    |           |
| Manage people, groups, rooms, plan and events |   ✅    |           |
| See dates of decisions and plan evaluations   |   ✅    |           |
| Create accounts and reset passwords           |   ✅    |           |

The app makes the password and sends it by email. If that email cannot be sent, the account is not created, so nobody is left without a way in. A reset also signs the person out everywhere, for example after a lost phone.

Everyone can change their own name and password (_Moje konto_).

## Guided tours

A welcome on the first sign-in, then a short tour the first time each main screen is opened. The **?** at the top plays it again.
