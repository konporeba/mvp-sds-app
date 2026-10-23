# Lessons Learned

> Append-only register of recurring rules and patterns. Re-read at start by /10x-frame, /10x-research, /10x-plan, /10x-plan-review, /10x-implement, /10x-impl-review.

## New tables inherit TRUNCATE and full write grants for API roles

- **Context**: supabase/migrations/20261023200000_create_profiles_and_roles.sql (F-01 admin-only-access)
- **Problem**: Supabase's default privileges grant every new `public` table `arwdDxtm` to `anon` and `authenticated`, including TRUNCATE, which ignores RLS. Enabling RLS and adding policies leaves TRUNCATE (and any operation without a policy) granted; `profiles` shipped that way until a manual grant inspection caught it.
- **Rule**: In every migration that creates a table, `revoke all on <table> from anon, authenticated`, then grant back only the operations its RLS policies cover. The table's pgTAP test asserts `truncate` is rejected (42501) for `authenticated`.
- **Applies to**: every new table in `supabase/migrations/`, and its tests in `supabase/tests/database/`
