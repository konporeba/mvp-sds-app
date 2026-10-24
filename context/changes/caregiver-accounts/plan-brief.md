# Caregiver Accounts — Plan Brief

> Full plan: `context/changes/caregiver-accounts/plan.md`

## What & Why

Roadmap S-02 (FR-001, FR-003, FR-004). Natalia, the admin, needs to create caregiver accounts herself: name, email and workshop. Each caregiver gets a password by email and opens the app straight into their workshop. Today only a developer-run script can create accounts, and the app can't send email at all.

## Starting Point

`profiles` holds only a role and is written only by a trigger and the service role. `create-admin.mjs` shows how to create a user and roll back. The service-role key is kept out of the Worker, and there is no email sending. Sign-in always lands on `/dashboard`.

## Desired End State

`/admin/accounts` lists caregivers, with a flag on anyone without a workshop, and lets Natalia create and edit them. A new caregiver receives a Polish email with a generated password, signs in, and lands on `/workshop`. Until S-04, that page shows the workshop's name. CI proves the full create → email → sign-in path; production sends real mail through Resend.

## Key Decisions Made

| Decision                    | Choice                                                         | Why (1 sentence)                                                                                           |
| --------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Where privileged code runs  | Service-role key as a Worker secret, behind one guarded module | One runtime and deploy path; lint confines the key to `auth.admin.createUser` and `deleteUser`.             |
| Email provider              | Resend with the user's own domain                              | Works over fetch from Workers, has a free tier, and S-07/S-08 can reuse it.                                |
| How the caregiver gets in   | Emailed generated password (16 typeable characters)            | Matches the PRD and Natalia's mental model; S-09 reset handles lost passwords.                             |
| Staff data                  | First and last name plus email                                 | Lists and later attendance records read as people, not addresses.                                          |
| Workshop on create          | Required; caregivers land on `/workshop`                       | "Opens straight into it" is true from day one; S-04 only adds content.                                     |
| Workshop archived           | Allowed; assigned caregivers become unassigned                 | Archiving is never blocked; the list flags them and `/workshop` explains.                                  |
| Email send fails            | Delete the new user and show an error                          | Never leaves an account nobody can sign in to; failures are visible.                                       |
| Testing                     | pgTAP plus smoke reading mail from Mailpit                     | CI covers the RLS and the whole path without real mail; production can only use Resend.                    |

## Scope

**In scope:**
- Name, email and workshop on `profiles`; admin-only edits; workshop rules
- Service-role module, email module (Resend/Mailpit), password generator, accounts service with rollback
- `/admin/accounts` list, create and edit pages and routes
- Role-based landing and the `/workshop` page
- Smoke, CI, deploy secrets and README Resend setup

**Out of scope:** password reset or resend (S-09), invite links, email changes, deleting or deactivating accounts, the workshop participant list (S-04), reminder and calendar mail (S-07/S-08), Playwright.

## Architecture / Approach

Natalia's form posts to `/api/admin/accounts`. The accounts service uses the service-role client only for `createUser`. It fills in the profile through Natalia's own RLS-bound client, so the database rules apply. It sends the email last; if anything fails, it deletes the user. The database clears a caregiver's workshop when that workshop is archived. Sign-in redirects to `/`, which sends caregivers to `/workshop`. Email goes through `src/lib/email.ts`: Resend in production, Mailpit (loopback only) locally and in CI.

## Phases at a Glance

| Phase                  | What it delivers                                                    | Key risk                                                     |
| ---------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1. Database            | Staff fields, admin update policy, workshop triggers, pgTAP         | Trigger interplay with S-01's room rules                     |
| 2. Server plumbing     | Env schema, guarded service-role client, email, accounts service    | The service-role key escaping its module                     |
| 3. Admin UI and API    | List, create and edit pages and routes, nav, room error messages    | Rollback correctness when the email fails                    |
| 4. Caregiver landing   | Role-based redirect and `/workshop`                                  | Breaking the existing sign-in flow                           |
| 5. CI, deploy, docs    | Smoke via Mailpit, production secrets, README Resend setup           | Production deploy before the Resend domain is verified       |

**Prerequisites:** S-01 deployed (done); a domain with DNS access for Resend; the production secrets added to the GitHub `production` environment before merging.
**Estimated effort:** ~3–4 sessions across 5 phases.

## Open Risks & Assumptions

- Resend deliverability depends on correct SPF/DKIM. A first test mail to Gmail and Outlook should confirm it lands in the inbox, not spam.
- A plaintext password stays in the caregiver's mailbox (accepted, per the PRD).
- A typo'd address that Resend accepts can't be detected at creation time; S-09's reset is the fix.
- The Worker now holds an RLS-bypassing key, so the lint guard and code review are the controls.

## Success Criteria (Summary)

- Natalia creates a caregiver in production and the email arrives with a working password.
- The caregiver signs in on a tablet and lands on their workshop.
- CI fails if the create → email → sign-in path breaks or the service-role key leaks outside its module.
