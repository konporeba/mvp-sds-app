-- Roles: every auth user has exactly one profile carrying their role.
--
--   admin      the manager; at most one (enforced by profiles_single_admin).
--   caregiver  every other user; the default for new accounts.
--
-- Profiles are written only by the trigger below and the service role; no
-- API role may insert, update or delete them, so nobody can promote themselves.
--
-- Pattern for later admin-only policies: call (select public.is_admin()).
-- It is security definer, so policies on profiles itself do not recurse,
-- and the (select ...) wrapper evaluates it once per statement.

create type public.app_role as enum ('admin', 'caregiver');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.app_role not null default 'caregiver',
  created_at timestamptz not null default now()
);

comment on table public.profiles is 'One row per auth user holding their role. Written only by handle_new_user() and the service role.';

create unique index profiles_single_admin on public.profiles (role) where role = 'admin';

-- Every new auth user gets a caregiver profile.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users created before this migration become caregivers.
insert into public.profiles (id)
select u.id from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;

-- select: a user sees their own profile; the admin sees all.
create policy profiles_select_own_or_admin on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

-- insert / update / delete: no policies for any API role (denied by RLS).
-- Grants are narrowed to select as well: it makes the intent explicit, and
-- truncate ignores RLS, so it must not be granted at all.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
