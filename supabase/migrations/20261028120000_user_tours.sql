-- First-sign-in guide: which tours each user has finished.
--
--   user_tours  one row per user per finished tour ("welcome", "dashboard", "workshop", …; the
--               keys live in src/lib/tours.ts). A row means "do not start this tour on its own
--               again"; the "?" button replays it anyway.
--
-- A user reads, inserts and deletes only their own rows ("Pokaż przewodnik od nowa" deletes them
-- all). Rows are never updated. Deleting the account deletes its rows.
--
-- Additive only: the deployed code ignores it.

create table public.user_tours (
  user_id uuid not null references auth.users (id) on delete cascade,
  tour text not null check (tour ~ '^[a-z][a-z0-9-]{0,39}$'),
  completed_at timestamptz not null default now(),
  primary key (user_id, tour)
);

comment on table public.user_tours is 'Guide tours each user has finished. A user reads, inserts and deletes only their own rows.';

alter table public.user_tours enable row level security;

revoke all on public.user_tours from anon, authenticated;

grant select on public.user_tours to authenticated;
grant insert (user_id, tour) on public.user_tours to authenticated;
grant delete on public.user_tours to authenticated;

create policy user_tours_select_own on public.user_tours
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy user_tours_insert_own on public.user_tours
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy user_tours_delete_own on public.user_tours
  for delete to authenticated
  using (user_id = (select auth.uid()));
