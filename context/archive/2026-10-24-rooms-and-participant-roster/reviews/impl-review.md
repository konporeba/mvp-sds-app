<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Rooms and Participant Roster

- **Plan**: context/changes/rooms-and-participant-roster/plan.md
- **Scope**: All phases (4 of 4)
- **Date**: 2026-10-24
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 2 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | PASS    |
| Scope Discipline    | WARNING |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | PASS    |
| Success Criteria    | WARNING |

## Evidence

- **Diff** `7073f41..HEAD` (54 files):
  - Every file named in the four phases' Changes Required is present.
  - The additions not named in the plan are supporting modules: `src/lib/admin-action.ts`, `notice.ts`, `dates.ts`, `services/result.ts`, `schemas/id.ts`, `components/Notice.astro`, `forms/SelectField.tsx` and `public/logo.png`.
  - Nothing in "What We're NOT Doing" was built: there's no decision history, CSV import, countdowns, theme toggle or i18n.
- **Re-run on the final code:**
  - `npm run lint` passes, `npx astro check` reports 0 errors, `npm run build` succeeds, and `npx supabase test db` passes 54/54. `npx prettier --check AGENTS.md` passes.
  - The full smoke test passed 58/58 against the local preview of this code, with the local admin demoted for the run, and left nothing behind. Read-only smoke passes.
- **Manual rows** (1.5–1.6, 2.6–2.8, 3.7–3.9, 4.7–4.10): each was ticked only after you confirmed it. The database evidence for 1.5 was queried and shown at the time.

## Findings

### F1 — Participant names and dates travel in redirect URLs

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/pages/api/admin/participants/index.ts:16-28, src/pages/api/admin/participants/[id].ts:19-31, src/pages/api/admin/participants/[id]/{archive,restore,delete}.ts
- **Detail**: Two kinds of redirect put personal data in the URL:
  - **Success notices** include the full name, e.g. `/admin/participants?notice=Dodano+uczestnika+Anna+Kowalczyk.`
  - **Failed saves** echo every typed field: first name, last name, home workshop, decision kind and dates, and plan evaluation date.

  Those URLs land in the browser history of shared facility devices. They also reach Cloudflare Workers Logs, which records request URLs because `observability` is on in `wrangler.jsonc`, and logs are kept outside the app's access rules. That weakens the data-minimisation rule (names and dates only, with dates readable by the admin only). Because the message is free text in `?error=`, anyone can also craft an admin link showing a misleading message.

- **Fix A ⭐ Recommended**: Move the outcome and typed values into a short-lived flash cookie (httpOnly, `SameSite=Lax`, path `/admin`, about 60 s), read and clear it on the next page load, and keep URLs free of personal data
  - Strength: No names or dates in URLs, history or logs. It keeps the "typed values survive a failed save" behaviour, and messages can no longer be injected through the URL.
  - Tradeoff: One small cookie helper, about 40 lines, used by every admin route and page. The smoke steps need to assert on the redirect path instead of `?notice=`.
  - Confidence: MED — a standard pattern, and Astro cookies are already used for the session.
  - Blind spot: Haven't confirmed exactly which URL fields Workers Logs retains, or for how long.
- **Fix B**: Drop names from notices ("Dodano uczestnika.") and stop echoing typed values on errors
  - Strength: A few-line change, and URLs carry only Polish messages.
  - Tradeoff: A server-side save error (rare, since the browser runs the same checks first) clears the form. `?error=` stays free text.
  - Confidence: HIGH — removes code rather than adding it.
  - Blind spot: How often database-only rules (e.g. an archived home workshop) fire in practice.
- **Decision**: FIXED (Fix A) — new `src/lib/flash.ts` (one-shot httpOnly `sds_flash` cookie, path `/admin`, 60 s, Secure over HTTPS); `adminAction` and all admin API routes redirect to bare paths; the five admin pages read the flash in frontmatter (typed values refill the form after a failed save); `src/lib/notice.ts` removed. Smoke asserts a bare path plus a flash notice or error (58/58 pass), and a manual check confirmed the notice shows once and is then cleared.

### F2 — Submit buttons never disable, so a double tap can create a duplicate participant

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/forms/SubmitButton.tsx:12; src/components/admin/ParticipantForm.tsx:63, RoomForm.tsx:63, auth/SignInForm.tsx:43
- **Detail**: `SubmitButton` relies on `useFormStatus()`, which only tracks forms whose `action` is a React function. These forms post natively to a URL, so `pending` is always false. The button never disables, and "Zapisywanie…" never shows. The facility is on a weak mobile connection and duplicate names are allowed, so a second tap while the first POST is in flight creates two identical participants. The limitation dates from the starter, but this change made it consequential.
- **Fix**: Add a `pending` prop to `SubmitButton`. Each form sets a `submitting` state once its checks pass and the native POST starts, which disables the button and shows the pending text until the page navigates.
- **Decision**: FIXED — `SubmitButton` takes `pending` (`useFormStatus` removed). New `src/components/hooks/useSubmitting.ts` holds the state and resets it when the page is restored from the back/forward cache. Sign-in, room and participant forms set it after validation passes and ignore a second submit.

### F3 — Extras beyond the plan are not recorded in it

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: supabase/migrations/20261024120000_create_rooms_and_participants.sql (`home_room_archived`), src/pages/admin/participants/[id].astro (archived home shown as "(zarchiwizowana)"), src/pages/dashboard.astro (admin link to Administracja), src/pages/admin/rooms/[id].astro and participants/[id].astro (404 page with a message instead of an empty response)
- **Detail**: Each addition is consistent with the plan's intent, and pgTAP covers `home_room_archived`. But the plan, which `/10x-archive` and future reviews treat as the source of truth, doesn't mention them. The 404 adaptation was forced by an ESLint crash on a top-level `return` in frontmatter (`@typescript-eslint/no-misused-promises`).
- **Fix**: Add an "Addendum (implementation)" to the plan listing these four items before archiving.
- **Decision**: FIXED — "Addendum (implementation)" added to plan.md (before Testing Strategy), covering the four extras plus the F1 and F2 fixes.

### F4 — Criterion 2.5's grep matches code identifiers

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/rooms-and-participant-roster/plan.md (Phase 2, Automated Verification)
- **Detail**: `grep -rnE "bg-cosmic|Sign in|Dashboard|Sign out|Password|Welcome" src/pages src/components` never returns nothing. It matches `signInWithPassword`, `LayoutDashboard`, `PasswordToggle`, `setPassword` and `showPassword`. Row 2.5 was ticked on a text-only variant, which found no English UI text. This is the same class of plan flaw as F-02's empty-array check.
- **Fix**: Change the criterion to match only user-visible text, e.g. `grep -rnE "bg-cosmic|[\">][^\"<{]*\\b(Sign in|Dashboard|Sign out|Password|Welcome)\\b[^\"<]*[\"<]" src/pages src/components`, which returns nothing on the current code.
- **Decision**: FIXED — plan.md Phase 2 criterion now uses the text-only grep; it returns nothing (exit 1) on the current code.
