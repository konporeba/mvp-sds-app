-- Rooms and the participant roster (S-01).
--
--   rooms                  workshops and specialist rooms (psychologist, physiotherapist)
--   participants           first and last name plus an optional home workshop; nothing else
--   participant_deadlines  the current decision and the next plan evaluation; admin only
--
-- Every user reads active rooms and participants; only the admin writes, and only
-- the admin sees archived rows and any dates. Dates live in their own table because
-- admin and caregivers share the authenticated role, so column grants cannot tell
-- them apart.
--
-- archived_at hides a record without losing it. Delete is for mistakes: tables that
-- reference rooms or participants use on delete restrict, so a record in use cannot
-- be deleted.
--
-- Rule violations raise check_violation (23514) with a stable message key that the
-- app maps to a Polish message: home_room_not_workshop, home_room_archived,
-- room_kind_in_use, room_archive_in_use.

create type public.room_kind as enum ('workshop', 'specialist');
create type public.decision_kind as enum ('three_months', 'one_year', 'two_years');

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  kind public.room_kind not null,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.rooms is 'Workshops and specialist rooms. Every user reads active rooms; only the admin writes and sees archived ones.';

-- Unique across active and archived rooms: an archived room is restored, not re-created.
create unique index rooms_name_unique on public.rooms (lower(name));

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (first_name = btrim(first_name) and char_length(first_name) between 1 and 80),
  last_name text not null check (last_name = btrim(last_name) and char_length(last_name) between 1 and 80),
  home_room_id uuid references public.rooms (id) on delete restrict,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.participants is 'Participant names and home workshop only (no other personal data). Every user reads active participants; only the admin writes and sees archived ones.';

create index participants_home_room_id_idx on public.participants (home_room_id);

create table public.participant_deadlines (
  participant_id uuid primary key references public.participants (id) on delete cascade,
  decision_kind public.decision_kind,
  decision_start date,
  decision_end date,
  plan_evaluation_due date,
  constraint participant_deadlines_decision_complete check (
    (decision_kind is null and decision_start is null and decision_end is null)
    or (decision_kind is not null and decision_start is not null and decision_end is not null)
  ),
  constraint participant_deadlines_decision_order check (decision_end > decision_start)
);

comment on table public.participant_deadlines is 'Current decision and next plan evaluation per participant. Admin only.';

-- An active participant's home is an active workshop. Security definer so the check
-- sees every room regardless of who writes.
create function public.check_participant_home_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  home public.rooms;
begin
  if new.home_room_id is null then
    return new;
  end if;

  select * into home from public.rooms where id = new.home_room_id;
  if home.kind <> 'workshop' then
    raise exception 'home_room_not_workshop' using errcode = 'check_violation';
  end if;
  if new.archived_at is null and home.archived_at is not null then
    raise exception 'home_room_archived' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_participant_home_room() from public, anon, authenticated;

create trigger participants_check_home_room
  before insert or update on public.participants
  for each row execute function public.check_participant_home_room();

-- A workshop that is home to an active participant stays an active workshop.
create function public.check_room_in_use()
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
  return new;
end;
$$;

revoke execute on function public.check_room_in_use() from public, anon, authenticated;

create trigger rooms_check_in_use
  before update of kind, archived_at on public.rooms
  for each row execute function public.check_room_in_use();

-- Saves a participant and its deadlines in one transaction (insert when p_id is null).
-- Security invoker: RLS applies, so only the admin can use it.
create function public.save_participant(
  p_id uuid,
  p_first_name text,
  p_last_name text,
  p_home_room_id uuid,
  p_decision_kind public.decision_kind,
  p_decision_start date,
  p_decision_end date,
  p_plan_evaluation_due date
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved_id uuid;
begin
  if p_id is null then
    insert into public.participants (first_name, last_name, home_room_id)
    values (p_first_name, p_last_name, p_home_room_id)
    returning id into saved_id;
  else
    update public.participants
    set first_name = p_first_name, last_name = p_last_name, home_room_id = p_home_room_id
    where id = p_id
    returning id into saved_id;

    if saved_id is null then
      raise exception 'participant_not_found' using errcode = 'no_data_found';
    end if;
  end if;

  insert into public.participant_deadlines (
    participant_id, decision_kind, decision_start, decision_end, plan_evaluation_due
  )
  values (saved_id, p_decision_kind, p_decision_start, p_decision_end, p_plan_evaluation_due)
  on conflict (participant_id) do update
  set decision_kind = excluded.decision_kind,
      decision_start = excluded.decision_start,
      decision_end = excluded.decision_end,
      plan_evaluation_due = excluded.plan_evaluation_due;

  return saved_id;
end;
$$;

revoke execute on function public.save_participant(uuid, text, text, uuid, public.decision_kind, date, date, date) from public, anon;
grant execute on function public.save_participant(uuid, text, text, uuid, public.decision_kind, date, date, date) to authenticated;

alter table public.rooms enable row level security;
alter table public.participants enable row level security;
alter table public.participant_deadlines enable row level security;

-- rooms: everyone reads active rooms, the admin reads all and writes.
create policy rooms_select_active_or_admin on public.rooms
  for select to authenticated
  using (archived_at is null or (select public.is_admin()));

create policy rooms_insert_admin on public.rooms
  for insert to authenticated
  with check ((select public.is_admin()));

create policy rooms_update_admin on public.rooms
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy rooms_delete_admin on public.rooms
  for delete to authenticated
  using ((select public.is_admin()));

-- participants: same rules as rooms.
create policy participants_select_active_or_admin on public.participants
  for select to authenticated
  using (archived_at is null or (select public.is_admin()));

create policy participants_insert_admin on public.participants
  for insert to authenticated
  with check ((select public.is_admin()));

create policy participants_update_admin on public.participants
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy participants_delete_admin on public.participants
  for delete to authenticated
  using ((select public.is_admin()));

-- participant_deadlines: admin only, for every operation.
create policy participant_deadlines_select_admin on public.participant_deadlines
  for select to authenticated
  using ((select public.is_admin()));

create policy participant_deadlines_insert_admin on public.participant_deadlines
  for insert to authenticated
  with check ((select public.is_admin()));

create policy participant_deadlines_update_admin on public.participant_deadlines
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy participant_deadlines_delete_admin on public.participant_deadlines
  for delete to authenticated
  using ((select public.is_admin()));

-- Grants match the policies: nothing for anon, no truncate (it ignores RLS).
revoke all on public.rooms, public.participants, public.participant_deadlines from anon, authenticated;
grant select, insert, update, delete on public.rooms, public.participants, public.participant_deadlines to authenticated;
