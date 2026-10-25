# Password reset — Plan Brief

> Full plan: `context/changes/password-reset/plan.md`

## What & Why

Admin resets a caregiver's password from the account page; a new generated password is emailed to the user's chosen address and their existing sessions end. It is the PRD's only answer to a lost phone or a departing caregiver (FR-002).

## Starting Point

Accounts are created by `createCaregiver` with a service-role client, a generated password and an emailed copy. No reset exists, and supabase-js cannot end a user's sessions by id.

## Desired End State

"Zresetuj hasło" with a confirm step on `/admin/accounts/[id]`. The caregiver is signed out on their next request and signs in with the emailed password. Caregivers and anonymous callers are refused.

## Key Decisions Made

| Decision | Choice | Why | Source |
| --- | --- | --- | --- |
| Ending sessions | Admin-only SECURITY DEFINER SQL function deleting `auth.sessions` | Immediate; no wider service-role use | Plan |
| Email failure | Password changed first; admin told to reset again | Old credentials are dead either way | Plan |
| Who/where | Caregivers only, on the account page | Matches existing UI and rules | Plan |
| Middleware | Stop logging `session_not_found` / `refresh_token_not_found` | Expected sign-outs (roadmap S-09 risk) | Plan |

## Scope

**In scope:** reset endpoint, SQL function, button, middleware log fix, tests.

**Out of scope:** self-service forgot-password, admin self-reset, deactivation, showing the password to the admin.

## Architecture / Approach

Admin check → generate password → `updateUserById` → `end_user_sessions` RPC → email, all in `accounts.ts`; route via `adminAction`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Session function | Migration + pgTAP | Depends on GoTrue's `auth.sessions` layout |
| 2. Service, route, UI | Reset flow, middleware fix, unit + smoke tests | Smoke must prove old sessions die |

**Prerequisites:** S-02 (done). **Estimated effort:** ~2 sessions.

## Open Risks & Assumptions

- Deleting `auth.sessions` rows is assumed to make `getUser()` fail for old access tokens; the smoke test verifies it.
- A failed email leaves the user locked out until the admin retries.

## Success Criteria (Summary)

- Admin reset delivers a working new password by email.
- Old password and old sessions stop working.
- Non-admins cannot reset.
