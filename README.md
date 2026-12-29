<div align="center">

<img src="docs/images/logo.png" width="88" alt="">

# SDS

**Where is everyone right now? One shared, live answer for a day-support centre.**

Attendance, who is in which room, deadlines and a shared calendar.<br>
On phones, tablets and computers, and it keeps working when the connection does not.

[All features](docs/features.md) · [How it is built](docs/architecture.md) · [Running it](docs/running-it.md) · [Putting it live](docs/deployment.md)

</div>

![The manager's dashboard: who is present today, what needs attention, each workshop, and the calendar](docs/images/dashboard.webp)

<sub>The app is in Polish. The pictures show the real app with an invented centre: every person, group and event in them is made up.</sub>

## Why it exists

SDS was made for a community self-help centre in Poland (_Środowiskowy Dom Samopomocy_, ŚDS), after a conversation with its manager about a normal day.

People move between workshops and specialists all day, so **staff walked around the building looking for them**. Deadlines slipped past despite the colour codes, news was lost in a group chat, and attendance for the monthly report was counted by hand.

Ready-made tools take attendance once a day. They do not follow a person from room to room.

## A few taps, and everyone knows

|                                                               1. Take attendance                                                                |                                                                2. Move someone                                                                 |                                                              3. Lose the connection                                                               |
| :---------------------------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/images/phone-attendance.webp" width="240" alt="The attendance list on a phone, with present and absent buttons for each person"> | <img src="docs/images/phone-move.webp" width="240" alt="Choosing where a person goes: a specialist, an activity outside, or another workshop"> | <img src="docs/images/phone-offline.webp" width="240" alt="Offline: a banner says that 4 changes are saved on the device and waiting to be sent"> |
|                                               ✓ or ✕ for each person, or everyone left in one go                                                |                                              Psychologist, pool or another workshop, in two taps                                               |                                               Keep tapping. It is all sent when the signal is back                                                |

Every other phone and tablet follows within seconds.

## What makes it different

### 📍 It follows people, not just attendance

Each group has its workshop for the week, so the app already knows where everyone should be. A move overrides that for today, and one tap brings the person back. [More](docs/features.md#who-is-where)

![All participants with the room each of them is in now, and filters for every room](docs/images/participants.webp)

### 📶 It is built for a bad connection

Every tap is saved on the device first, with the time it was made. When two devices disagree, the newer tap wins. If the server refuses a change, you are told; nothing disappears quietly. [More](docs/features.md#offline)

### ⏰ It remembers the deadlines

One month before a decision or a plan evaluation runs out, the manager gets a reminder in the app and by email, and another a week before. If the check itself ever stops running, the dashboard says so. [More](docs/features.md#deadline-reminders)

### 📊 The monthly report counts itself

Days present and absent, for each person, with the reasons. Days that were never checked stand out, and late corrections are allowed. [More](docs/features.md#monthly-attendance)

![Attendance for a month: a calendar showing which days are complete, and totals for each person](docs/images/attendance.webp)

## And also

| Feature                                                    | In short                                                                               |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 🗓️ **[Shared calendar](docs/features.md#shared-calendar)** | The manager adds an event, and everyone hears about it in the app and by email         |
| 🔁 **[Group rotation](docs/features.md#group-rotation)**   | Which group is in which workshop, week by week; the week moves on by itself on Mondays |
| 🕐 **[Hours](docs/features.md#hours)**                     | What is on now and what comes next                                                     |
| 👥 **[Accounts](docs/features.md#accounts)**               | One manager and any number of caregivers, with no public sign-up                       |
| 🧭 **[Guided tours](docs/features.md#guided-tours)**       | A short tour on the first visit to each screen                                         |

## Under the hood

```mermaid
flowchart LR
  tap([A tap]) --> queue[(Queue on<br>the device)]
  queue -->|when online| worker[App on<br>Cloudflare Workers]
  worker --> db[(Supabase<br>Postgres)]
  db -->|live signal| screens[Every other<br>screen]
  timer[Every 6 hours] --> worker
  worker -->|reminders and news| mail[Email]
```

| Part                               | Built with                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                                | [Astro](https://astro.build/), [React](https://react.dev/), [Tailwind](https://tailwindcss.com/) and [shadcn/ui](https://ui.shadcn.com/), in TypeScript |
| Server and timer                   | [Cloudflare Workers](https://workers.cloudflare.com/)                                                                                                   |
| Database, sign-in and live updates | [Supabase](https://supabase.com/)                                                                                                                       |
| Offline                            | IndexedDB and a service worker                                                                                                                          |
| Email                              | [Resend](https://resend.com/)                                                                                                                           |
| Delivery                           | GitHub Actions: every change is checked, then deployed from `main`                                                                                      |

**The database is the last line of defence.** Who may see or change what is decided by rules in the database itself, not only by hiding buttons. [How it is built](docs/architecture.md) explains the other decisions.

## Privacy

- **As little as possible is stored:** a name, a group, two kinds of dates and attendance. There are no health notes, addresses or phone numbers. The most a record says about an absence is "sick leave", "excused" or "other".
- **The dates** of decisions and plan evaluations can be seen only by the manager.
- **Paper stays.** Signatures on paper are still required, so the app works beside them and does not replace them.

## Try it

Needs [Docker](https://www.docker.com/) and the Node.js version in `.nvmrc`. No cloud account is needed.

```bash
npm install
npx supabase start
npm run dev
```

[Running it](docs/running-it.md) covers the keys and the first account, which come before `npm run dev`.

## Status

The first release is complete, and the app is live. Every step on the [roadmap](context/foundation/roadmap.md) is built.

For how it was planned, see the [product requirements](context/foundation/prd.md) and the plan of each change in [`context/archive/`](context/archive/). Rules for working on the code are in [AGENTS.md](AGENTS.md).

## Licence

MIT, see [LICENSE](LICENSE). The project was started from the [10x Astro Starter](https://github.com/przeprogramowani/10x-astro-starter), which is MIT too.
