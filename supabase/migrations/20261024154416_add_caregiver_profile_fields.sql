-- Caregiver accounts (S-02): staff names, email and workshop on profiles.
--
--   first_name, last_name  set by the admin; null for accounts made outside the app
--                          (create-admin, smoke), so nullable here and required by the app
--   email                  copied from auth.users by handle_new_user(); read-only to the API
--   workshop_room_id       the caregiver's workshop: an active workshop, or null
--
-- The admin updates names and workshop; role and email stay unwritable through the
-- API (column grants), and caregivers still write nothing (no policy for them).
--
-- Archiving a workshop clears it from the caregivers assigned to it, who then see an
-- "unassigned" screen; turning an assigned workshop into a specialist room is refused,
-- and deleting it fails through on delete restrict.
--
-- Rule violations raise check_violation (23514) with a stable message key:
-- profile_room_not_workshop, profile_room_archived, room_kind_assigned.

alter table public.profiles
  add column first_name text check (first_name = btrim(first_name) and char_length(first_name) between 1 and 80),
  add column last_name text check (last_name = btrim(last_name) and char_length(last_name) between 1 and 80),
  add column email text,
  add column workshop_room_id uuid references public.rooms (id) on delete restrict;

comment on table public.profiles is 'One row per auth user: role, staff name, email and workshop. Rows are created by handle_new_user(); the admin updates names and workshop; role is written only by the service role.';

create index profiles_workshop_room_id_idx on public.profiles (workshop_room_id);

-- Every new auth user gets a caregiver profile carrying their email.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end;
$$;

-- Profiles created before this migration.
update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id and p.email is null;

-- A caregiver's workshop is an active workshop. Security definer so the check
-- sees every room regardless of who writes.
create function public.check_profile_workshop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  workshop public.rooms;
begin
  if new.workshop_room_id is null then
    return new;
  end if;

  select * into workshop from public.rooms where id = new.workshop_room_id;
  if workshop.kind <> 'workshop' then
    raise exception 'profile_room_not_workshop' using errcode = 'check_violation';
  end if;
  if workshop.archived_at is not null then
    raise exception 'profile_room_archived' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_profile_workshop() from public, anon, authenticated;

create trigger profiles_check_workshop
  before insert or update of workshop_room_id on public.profiles
  for each row execute function public.check_profile_workshop();

-- A workshop that is home to an active participant stays an active workshop, and a
-- workshop assigned to a caregiver stays a workshop.
create or replace function public.check_room_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.participants
    where home_room_id = new.id and archived_at is null
  ) then
    if new.kind <> 'workshop' then
      raise exception 'room_kind_in_use' using errcode = 'check_violation';
    end if;
    if new.archived_at is not null and old.archived_at is null then
      raise exception 'room_archive_in_use' using errcode = 'check_violation';
    end if;
  end if;
  if new.kind <> 'workshop' and exists (
    select 1 from public.profiles where workshop_room_id = new.id
  ) then
    raise exception 'room_kind_assigned' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Archiving a workshop unassigns its caregivers (after the checks above have passed).
create function public.unassign_archived_workshop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    update public.profiles set workshop_room_id = null where workshop_room_id = new.id;
  end if;
  return null;
end;
$$;

revoke execute on function public.unassign_archived_workshop() from public, anon, authenticated;

create trigger rooms_unassign_archived_workshop
  after update of archived_at on public.rooms
  for each row execute function public.unassign_archived_workshop();

-- update: the admin edits any profile's names and workshop.
create policy profiles_update_admin on public.profiles
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Column grants keep role and email out of reach even for the admin's session.
grant update (first_name, last_name, workshop_room_id) on public.profiles to authenticated;
