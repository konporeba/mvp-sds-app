# Lessons Learned

> Append-only register of recurring rules and patterns. Re-read at start by /10x-frame, /10x-research, /10x-plan, /10x-plan-review, /10x-implement, /10x-impl-review.

## New tables inherit TRUNCATE and full write grants for API roles

- **Context**: supabase/migrations/20261023200000_create_profiles_and_roles.sql (F-01 admin-only-access)
- **Problem**: Supabase's default privileges grant every new `public` table `arwdDxtm` to `anon` and `authenticated`, including TRUNCATE, which ignores RLS. Enabling RLS and adding policies leaves TRUNCATE (and any operation without a policy) granted; `profiles` shipped that way until a manual grant inspection caught it.
- **Rule**: In every migration that creates a table, `revoke all on <table> from anon, authenticated`, then grant back only the operations its RLS policies cover. The table's pgTAP test asserts `truncate` is rejected (42501) for `authenticated`.
- **Applies to**: every new table in `supabase/migrations/`, and its tests in `supabase/tests/database/`

## State derived from a mutable value needs an explicit rule for reverts

- **Context**: supabase/migrations/20261026120000_deadline_reminders.sql:57 (S-07 deadline-reminders)
- **Problem**: A reminder is "open" while its due_date equals the participant's current date. Changing a date and changing it back reopens the old rows on the dashboard with emailed_at still set, so no new email goes out.
- **Rule**: When a record's open/closed state is derived from a mutable value, decide and test what happens when the value returns to an earlier one.
- **Applies to**: any "open while X equals the current value" view or query in `supabase/migrations/` and its pgTAP tests

## Amend the plan when implementation deviates

- **Context**: src/lib/reminders.ts:30 (S-07 deadline-reminders)
- **Problem**: The plan fixed a function signature (reminderLabel with a stage argument) and a local trigger path (/__scheduled) that implementation found unnecessary or wrong, and the plan was never amended.
- **Rule**: When implementation changes a signature, path or command the plan names, add a one-line addendum to the plan in the same phase.
- **Applies to**: every `context/changes/<id>/plan.md` during `/10x-implement`
