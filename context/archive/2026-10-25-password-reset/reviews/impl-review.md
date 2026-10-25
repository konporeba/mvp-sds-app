<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Password reset

- **Plan**: context/changes/password-reset/plan.md
- **Scope**: Full plan (phases 1–2 of 2)
- **Date**: 2026-10-25
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Checks: lint, `astro check`, unit tests (74), build and `supabase test db` pass at HEAD (code unchanged since they were run). Smoke: all password-reset steps pass; the Realtime move-latency step fails on the local stack, as it did before this change. Manual rows 2.7 and 2.8 were confirmed by the user.

Checked against the hard rules: the offline queue pauses on 401 and resumes for the same `userId` after sign-in (`src/lib/offline-queue.ts:261`), so queued taps survive a reset; the service-role client is still used only in `accounts.ts`; the function revokes `public`/`anon` and re-checks `is_admin()`.

## Findings

### F1 — Reset does not stop a stolen access token from calling Supabase directly

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261027120000_end_user_sessions.sql:26 (`supabase/config.toml` `jwt_expiry = 3600`)
- **Detail**: Deleting `auth.sessions` makes the app's `getUser()` reject the old tokens at once (smoke-verified), but PostgREST validates the JWT signature and expiry only. A lost phone's access token can still call the Supabase REST API directly (attendance and move writes allowed by RLS) for up to one hour after the reset.
- **Fix**: Record the residual window (up to `jwt_expiry`, 1 h) as an accepted risk in the README's access-control notes, and shorten `jwt_expiry` later only if it matters.
  - Strength: Honest about what "ends sessions" means; no extra moving parts.
  - Tradeoff: The window remains; shortening it costs more token refreshes for every user.
  - Confidence: MEDIUM — based on how GoTrue/PostgREST validate JWTs; not tested here.
  - Blind spot: Whether the hosted project's `jwt_expiry` differs from the local config.
- **Decision**: FIXED

### F2 — Reset reuses the `account_create_not_configured` log event

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/lib/services/accounts.ts:140
- **Detail**: `requireAdmin` is now shared, so a missing service key on a reset is logged as `account_create_not_configured`.
- **Fix**: Rename the event to `account_not_configured`.
- **Decision**: FIXED

### F3 — Progress row 2.6 title was edited

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/password-reset/plan.md:166
- **Detail**: The progress convention says not to rename step titles; a parenthetical about the Realtime failure was appended to row 2.6.
- **Fix**: Move the note out of the row into a one-line addendum below the Progress section.
- **Decision**: FIXED
