<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Offline-Safe Marks and Moves

- **Plan**: context/changes/offline-safe-marks-and-moves/plan.md
- **Scope**: Full plan (Phases 1–6 of 6)
- **Date**: 2026-10-25
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated checks (lint, astro check, 37 unit tests, build, 203 pgTAP tests, smoke) all passed at the end of phase 6; manual rows were confirmed by the user. Migrations are additive (old `set_attendance`, nullable `client_id`, superset policies).

## Findings

### F1 — Worker times out a first visit on a slow connection

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: public/sw.js:36
- **Detail**: `networkFirst` aborts every fetch after 4 s, then falls back to the cache. When nothing is cached yet (first visit, or after sign-out cleared the data cache) the abort rethrows and the browser shows its error page although the network would have answered. On the facility's unstable mobile connection this breaks the first load of a screen and the post-sign-out load.
- **Fix**: Look up the cached copy first and apply the timeout only when one exists; with no cached copy use a plain `fetch`.
- **Decision**: FIXED (timeout only when a cached copy exists)

### F2 — Cached pages are not cleared when a different user signs in

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Scope Discipline
- **Location**: src/layouts/Layout.astro:48
- **Detail**: Plan: "cached list JSON and pages contain participant names, so the sign-out handler must clear the SW caches". Only the sign-out form clears them. If a session simply expires and another user signs in on the same tablet, the previous user's cached pages stay in `sds-data-v1` and are served offline to the new user (keyed by URL, not user). Participant names are not secret between staff, but the plan treats them as personal data.
- **Fix A ⭐ Recommended**: Also clear the data caches on the sign-in form submit (`/api/auth/signin`).
  - Strength: Two-line extension of the existing submit listener; covers expired sessions.
  - Tradeoff: The same user signing in again loses the offline copy until the next online visit.
  - Confidence: HIGH — the queue is in IndexedDB and is unaffected.
  - Blind spot: Sign-in is a full-page POST; the clear must finish before navigation (page-side `caches.delete` is async, same as sign-out).
- **Fix B**: Accept and document the risk.
  - Strength: No code change.
  - Tradeoff: Leaves a gap against the plan's stated rule.
  - Confidence: MEDIUM — depends on whether tablets are shared.
  - Blind spot: Whether tablets are personal or shared at the facility.
- **Decision**: FIXED via Fix A (sign-in also clears data caches)

### F3 — Asset cache never evicts old hashed files

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: public/sw.js:2
- **Detail**: `VERSION` is a constant, so `sds-assets-v1` collects every `/_astro/*` file of every deploy. Harmless for correctness (HTML is network-first), but storage grows slowly.
- **Fix**: Bump `VERSION` when shipping a breaking worker change, or prune `/_astro/` entries not referenced by the latest page.
- **Decision**: SKIPPED

### F4 — Unplanned lint override; sign-out handled in the layout

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: eslint.config.js:100
- **Detail**: Plan listed `src/pages/api/auth/signout.ts` and the sign-out button for the cache clear; the implementation uses a submit listener in `Layout.astro` instead, and adds a worker block to `eslint.config.js`. Both are benign and smaller than planned.
- **Fix**: None needed; note it in the plan as an addendum if desired.
- **Decision**: SKIPPED
