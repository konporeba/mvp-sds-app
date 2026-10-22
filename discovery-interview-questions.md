# Discovery Interview — Question Guide

**Meeting:** first conversation with the care unit (staff representatives + end users)
**Goal:** collect enough raw material to run `/10x-shape` → `/10x-prd` (Playbook steps 1–3) without a "phantom PRD".
**Legend:** ⭐ = must-ask if time is short · 🧑‍⚕️ = ask staff/representatives · 🙋 = ask end users (patients/clients) or their caregivers

---

## How to ask (read before the meeting)

1. **Ask about the past, not the future.** "Tell me about the last time…" beats "Would you use an app that…?". People are polite about ideas; they're accurate about what already happened.
2. **Don't pitch a solution.** If you hear "it would be great to have X", follow up with "Why? What happens today without X? When did that last happen?"
3. **Dig for cost.** For every pain: how often, how long, who suffers, what do they do instead.
4. **With end users with cognitive or neurological difficulties:** one question at a time, short concrete sentences, allow time, let a caregiver/therapist support, show rather than describe (paper sketches, their own phone), watch them use their current tools. Agree on consent and what you may record beforehand.
5. **Write down exact quotes.** `/10x-shape` works best on verbatim notes, not your interpretation.

---

## 1. Context & people in the room (5 min)

- ⭐ 🧑‍⚕️ What does your unit do, for whom, and how? (diagnoses/conditions, age range, in-patient / out-patient / at-home)
- 🧑‍⚕️ Who works with the clients day-to-day? (therapists, neuropsychologists, doctors, nurses, social workers, volunteers, family)
- 🧑‍⚕️ Who initiated the idea of building software, and why now? What triggered it?
- ⭐ 🧑‍⚕️ Who will decide that the application is "done" and accepted? Who signs off?

## 2. The problem — Pain · Person · Moment · Cost  → *Vision & Problem Statement*

- ⭐ 🧑‍⚕️🙋 What is the hardest part of your day / of the therapy / of the care process right now?
- ⭐ 🧑‍⚕️🙋 Tell me about the **last time** that problem happened. What exactly happened, step by step?
- ⭐ 🧑‍⚕️ Who feels this pain most — staff, clients, families? (name a role, not "everyone")
- 🧑‍⚕️🙋 In what situation does it hurt — at what moment of the day or process?
- ⭐ 🧑‍⚕️ What does it cost today? (hours of staff time, missed sessions, errors, client regression, stress, money)
- 🧑‍⚕️ How often does it happen? Daily, weekly, per client?
- 🧑‍⚕️ What have you already tried to fix it? Why didn't it work / why did you stop?
- 🧑‍⚕️ If this problem disappeared tomorrow, what would change for you and for the clients?
- 🧑‍⚕️ What would have to be true for this to be the **wrong** problem to solve with software?

## 3. Current way of working  → *Current System* (confirms greenfield vs brownfield)

- ⭐ 🧑‍⚕️ What tools do you use today? (paper, Excel, Word templates, WhatsApp, email, existing medical / EHR software, apps for clients)
- ⭐ 🧑‍⚕️🙋 Can you show me how you do it right now? (ask to see real forms, spreadsheets, screens — anonymised)
- 🧑‍⚕️ Is there any existing system we must replace, extend, or integrate with? Who owns it?
- 🧑‍⚕️ Which parts of the current process work well and **must not break**?
- 🙋 What apps or devices do you use on your own every day? What's easy and what's frustrating about them?

## 4. Users & personas  → *User & Persona*

- ⭐ 🧑‍⚕️ Who will actually use the application? List every type of user. (client, caregiver/family member, therapist, coordinator, admin, management)
- ⭐ 🧑‍⚕️ Which **one** of them is the most important user for the first version?
- 🧑‍⚕️🙋 For the main end user: what are their typical difficulties? (memory, attention, orientation, reading, speech, vision, motor/hand control, fatigue, emotional regulation)
- 🙋 Does the client use the app alone, or always with someone's help?
- 🧑‍⚕️🙋 What devices do they have and use? (own smartphone, tablet from the unit, computer, none) — Android vs iPhone?
- 🙋 Where and when would it be used? (at home, at the unit, outdoors, alone in the evening…)
- 🧑‍⚕️ How many clients and staff are we talking about now, and in 1–2 years?

## 5. Access & roles  → *Access Control*

- ⭐ 🧑‍⚕️ How should people get into the app? Can clients realistically handle passwords? (alternatives: login by staff, PIN, QR code/link, device-bound profile)
- ⭐ 🧑‍⚕️ Who can see whose data? (client sees only their own; therapist sees assigned clients; family sees…?)
- 🧑‍⚕️ Are there roles that see or do different things? (admin, therapist, caregiver, client)
- 🧑‍⚕️ Who creates accounts and removes them when a client leaves the program?
- 🧑‍⚕️ What is the **smallest** access model that would still make the first version useful?

## 6. The first useful flow (MVP / "north star slice")  → *Success Criteria*, *Roadmap*

- ⭐ 🧑‍⚕️🙋 If the app could do only **one thing** well in the first version, what should it be?
- ⭐ 🧑‍⚕️ Walk me through that first use, step by step: who opens it, what do they do, what do they see, what happens next?
- ⭐ 🧑‍⚕️ How will we know it worked? What would you measure or observe after a month? (e.g. fewer missed appointments, less time on paperwork, client completes exercises daily)
- 🧑‍⚕️ What's one nice-to-have that would make it even better, but isn't essential?
- ⭐ 🧑‍⚕️ What must never happen? (guardrails — e.g. client sees someone else's data, a missed medication reminder, client gets confused/frustrated and gives up)
- 🧑‍⚕️ Which clients could test an early version with us? Can we come back and observe them?

## 7. Capabilities  → *Functional Requirements* & *User Stories*

For each capability mentioned, ask: **who** does it, **why**, **how often**, and is it **must-have or nice-to-have** for version 1.

Topics to probe (only those that come up naturally — don't suggest them as features):

- 🧑‍⚕️🙋 Reminders & schedule (appointments, medications, daily routine, tasks)
- 🧑‍⚕️🙋 Exercises / cognitive training / therapy homework
- 🧑‍⚕️ Progress tracking, mood or symptom diary, observations, notes
- 🧑‍⚕️ Communication between client, family and staff
- 🧑‍⚕️ Reports for staff, management, funders or doctors
- 🧑‍⚕️ Content management (who prepares exercises / instructions / materials?)

Follow-ups:

- 🧑‍⚕️ For the most important capability: "Given [situation], when [user does X], then [what should happen]?" (captures acceptance criteria / user story)
- 🧑‍⚕️ What is the strongest argument **against** including this in the first version?

## 8. The rule the app applies  → *Business Logic* (avoid an "empty CRUD" app)

- ⭐ 🧑‍⚕️ What decision does the app make or support, beyond just storing information? Examples to listen for:
  - **Workflow** — client/task moves through stages with rules
  - **Prioritization** — who needs attention first
  - **Validation / alerting** — flag missed tasks, worrying changes
  - **Scoring / calculation** — test results, progress indicators
  - **Recommendation / adaptation** — adjust difficulty, suggest next exercise
- ⭐ 🧑‍⚕️ How do you make that decision today, by hand? What information do you use?
- 🧑‍⚕️ Are there clinical scales, protocols or standards we must follow exactly?
- 🧑‍⚕️ Does the app make or influence any **medical/clinical decision**? (important: may trigger medical-device regulations — clarify early)

## 9. Quality requirements  → *Non-Functional Requirements*

- ⭐ 🧑‍⚕️🙋 Accessibility needs: font size, contrast, simple language, icons/pictograms, voice/audio, few steps per screen, no time limits, forgiving of mistakes?
- 🧑‍⚕️ Which languages are needed?
- 🧑‍⚕️🙋 Must it work without internet (offline)?
- 🧑‍⚕️ How fast must it respond or notify? Are there time-critical moments?
- 🧑‍⚕️ How long must data be kept, and when must it be deleted?
- 🧑‍⚕️ Must data stay in a specific country / the EU?

## 10. Data, privacy & security  → feeds *Test Plan* risk map & *Infrastructure*

- ⭐ 🧑‍⚕️ What personal and health data will the app hold? Could we work with less (pseudonymised, no diagnosis)?
- ⭐ 🧑‍⚕️ Who in your organisation is responsible for data protection (DPO)? Do you have existing GDPR procedures, consents, data processing agreements?
- 🧑‍⚕️ Who gives consent for clients with limited legal capacity — the client, a guardian?
- 🧑‍⚕️ What's the worst thing that could happen if data leaked or the app stopped working for a day?
- 🧑‍⚕️ Are there audits, certifications, or funder requirements to meet?

## 11. Framing, timeline & constraints  → PRD frontmatter (`product_type`, `target_scale`, `timeline_budget`)

- ⭐ 🧑‍⚕️ What form do you imagine: mobile app, web app in a browser, tablet kiosk at the unit? Why?
- ⭐ 🧑‍⚕️ Is there a hard deadline? (grant period, pilot start, reporting date) What is the date?
- ⭐ 🧑‍⚕️ What is the budget and how is it funded? Does funding impose conditions (ownership, open source, reporting)?
- 🧑‍⚕️ Who will maintain the app after launch? Do you have IT staff or an IT provider?
- 🧑‍⚕️ Any hosting constraints or preferences from your IT/organisation? (existing servers, cloud, Microsoft/Google accounts)
- 🧑‍⚕️ Who can we contact for quick questions during development, and how often can we meet?

## 12. What we are NOT building  → *Non-Goals*

- ⭐ 🧑‍⚕️ What should we explicitly leave out of the first version, so it doesn't creep back in? (e.g. integration with hospital system, family portal, multiple languages, offline mode, AI features, billing)
- 🧑‍⚕️ Is there anything other software already does well, that we should **not** duplicate?

## 13. Closing (5 min)

- ⭐ 🧑‍⚕️ Is there anything important I didn't ask about?
- 🧑‍⚕️ Can you share anonymised documents, forms or examples of current materials?
- 🧑‍⚕️ Who else should I talk to? (a specific therapist, a client willing to test, the IT person, the DPO)
- ⭐ 🧑‍⚕️ Agree on the next step: I'll come back with a short summary of the scope and first version to confirm.

---

## After the meeting — mapping answers to the playbook

| Interview section | Lands in (`shape-notes.md` → `prd.md`) | Later playbook step |
|---|---|---|
| 2. Problem | Vision & Problem Statement | — |
| 3. Current way of working | Current System / Constraints & Preserved Behavior | Step 1 (greenfield vs brownfield) |
| 4. Users | User & Persona | — |
| 5. Access & roles | Access Control | — |
| 6. First useful flow | Success Criteria (Primary / Secondary / Guardrails) | Step 7 roadmap north star slice |
| 7. Capabilities | Functional Requirements (FR-NNN) + User Stories (Given/When/Then) | Steps 7–10 |
| 8. Rule the app applies | Business Logic (one sentence) | — |
| 9. Quality | Non-Functional Requirements | Step 12 test plan |
| 10. Data & security | NFRs + Open Questions | Steps 12 (risk map), 19 (infra) |
| 11. Framing & timeline | `product_type`, `target_scale`, `timeline_budget`; stack/hosting notes → `## Forward: tech-stack` | Steps 4, 19 |
| 12. Non-goals | Non-Goals | — |
| Unanswered items | Open Questions | Step 3 gate (close before stack selection) |

**Next action:** put your raw notes and quotes in one file (e.g. `notes/meeting-YYYY-MM-DD.md`) and run `/10x-shape @notes/meeting-YYYY-MM-DD.md`.
