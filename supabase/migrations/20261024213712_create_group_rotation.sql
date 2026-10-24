-- Participant groups and the weekly workshop rotation (S-03).
--
--   participant_groups  named groups (I A … III B); each participant belongs to at most one
--   rotation_weeks      the rotation's weeks, numbered 1…N without gaps (seeded with 1–6)
--   rotation_workshops  the plan's columns: the workshops the groups rotate through, in order
--   rotation_slots      one cell of the plan: in week W, workshop R hosts group G
--   rotation_state      a single row: the current week, set by hand by the admin, and when
--
-- Each week a group spends the whole week in one workshop, so a participant's workshop for
-- the day is their group's cell in the current week. Specialists (physiotherapy, psychology)
-- are not part of the plan. participants.home_room_id is deprecated: nothing reads or writes
-- it any more, and a later change drops it.
--
-- Every user reads all of this; only the admin writes. Multi-row writes go through security
-- invoker functions, so RLS still applies inside them.
--
-- Rule violations raise check_violation (23514) with a stable message key that the app maps
-- to a Polish message: rotation_week_not_next, rotation_week_not_last,
-- rotation_room_not_workshop, rotation_room_archived, room_kind_in_rotation,
-- room_archive_in_rotation.

create table public.participant_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 20),
  created_at timestamptz not null default now()
);

comment on table public.participant_groups is 'Participant groups that rotate through the workshops together. Every user reads; only the admin writes.';

create unique index participant_groups_name_unique on public.participant_groups (lower(name));

alter table public.participants
  add column group_id uuid references public.participant_groups (id) on delete restrict;

create index participants_group_id_idx on public.participants (group_id);

comment on column public.participants.home_room_id is 'Deprecated by the group rotation (S-03): not read or written by the app; to be dropped.';

create table public.rotation_weeks (
  number smallint primary key check (number between 1 and 12)
);

comment on table public.rotation_weeks is 'Weeks of the rotation, numbered 1…N without gaps. Every user reads; only the admin adds or removes the last week.';

create table public.rotation_workshops (
  room_id uuid primary key references public.rooms (id) on delete restrict,
  position smallint not null
);

comment on table public.rotation_workshops is 'The rotation''s columns: active workshops, ordered by position. Every user reads; only the admin writes.';

create table public.rotation_slots (
  week smallint not null references public.rotation_weeks (number) on delete cascade,
  room_id uuid not null references public.rotation_workshops (room_id) on delete cascade,
  group_id uuid not null references public.participant_groups (id) on delete restrict,
  primary key (week, room_id),
  -- A group spends a given week in one workshop only.
  unique (week, group_id)
);

comment on table public.rotation_slots is 'One cell of the plan: the group a workshop hosts in a week. Every user reads; only the admin writes.';

create index rotation_slots_group_id_idx on public.rotation_slots (group_id);
create index rotation_slots_room_id_idx on public.rotation_slots (room_id);

create table public.rotation_state (
  id boolean primary key default true check (id),
  current_week smallint references public.rotation_weeks (number) on delete set null,
  set_at timestamptz
);

comment on table public.rotation_state is 'Single row: the rotation week set by hand by the admin, and when it was set. Every user reads; only the admin updates.';

insert into public.rotation_weeks (number) select generate_series(1, 6);
insert into public.rotation_state (id) values (true);

-- Weeks stay contiguous: a new week is the next number, and only the last week is removed.
create function public.check_rotation_week()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_week smallint;
begin
  select max(number) into last_week from public.rotation_weeks;
  if tg_op = 'INSERT' then
    if new.number <> coalesce(last_week, 0) + 1 then
      raise exception 'rotation_week_not_next' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if old.number <> last_week then
    raise exception 'rotation_week_not_last' using errcode = 'check_violation';
  end if;
  return old;
end;
$$;

revoke execute on function public.check_rotation_week() from public, anon, authenticated;

create trigger rotation_weeks_check
  before insert or delete on public.rotation_weeks
  for each row execute function public.check_rotation_week();

-- The deprecated home workshop is only checked when it changes, so a hidden value (an
-- archived room the app no longer shows) never blocks saving or restoring a participant.
create or replace function public.check_participant_home_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  home public.rooms;
begin
  if new.home_room_id is null
    or (tg_op = 'UPDATE' and new.home_room_id is not distinct from old.home_room_id) then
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

-- A column of the plan is an active workshop. Security definer so the check sees every
-- room regardless of who writes.
create function public.check_rotation_workshop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  workshop public.rooms;
begin
  select * into workshop from public.rooms where id = new.room_id;
  if workshop.kind <> 'workshop' then
    raise exception 'rotation_room_not_workshop' using errcode = 'check_violation';
  end if;
  if workshop.archived_at is not null then
    raise exception 'rotation_room_archived' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_rotation_workshop() from public, anon, authenticated;

create trigger rotation_workshops_check
  before insert or update of room_id on public.rotation_workshops
  for each row execute function public.check_rotation_workshop();

-- A workshop in the plan stays an active workshop, and a workshop assigned to a caregiver
-- stays a workshop. The participants' home workshop no longer blocks anything (deprecated).
create or replace function public.check_room_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.rotation_workshops where room_id = new.id) then
    if new.kind <> 'workshop' then
      raise exception 'room_kind_in_rotation' using errcode = 'check_violation';
    end if;
    if new.archived_at is not null and old.archived_at is null then
      raise exception 'room_archive_in_rotation' using errcode = 'check_violation';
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

-- Saves a participant, their group and their deadlines in one transaction (insert when
-- p_id is null). Replaces save_participant, which the previous deploy still calls; it
-- never touches home_room_id. Security invoker: RLS applies, so only the admin can use it.
create function public.save_participant_with_group(
  p_id uuid,
  p_first_name text,
  p_last_name text,
  p_group_id uuid,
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
    insert into public.participants (first_name, last_name, group_id)
    values (p_first_name, p_last_name, p_group_id)
    returning id into saved_id;
  else
    update public.participants
    set first_name = p_first_name, last_name = p_last_name, group_id = p_group_id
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

revoke execute on function public.save_participant_with_group(uuid, text, text, uuid, public.decision_kind, date, date, date) from public, anon;
grant execute on function public.save_participant_with_group(uuid, text, text, uuid, public.decision_kind, date, date, date) to authenticated;

-- Replaces every cell of the plan at once, so swapping two groups within a week never
-- trips the one-workshop-per-group-per-week rule halfway through.
-- p_cells: [{"week": 1, "room_id": "…", "group_id": "…"}, …]
create function public.save_rotation_grid(p_cells jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.rotation_slots where true;
  insert into public.rotation_slots (week, room_id, group_id)
  select (cell ->> 'week')::smallint, (cell ->> 'room_id')::uuid, (cell ->> 'group_id')::uuid
  from jsonb_array_elements(coalesce(p_cells, '[]'::jsonb)) as cell;
end;
$$;

revoke execute on function public.save_rotation_grid(jsonb) from public, anon;
grant execute on function public.save_rotation_grid(jsonb) to authenticated;

-- Sets the plan's columns to exactly these rooms, in this order. Columns left out are
-- removed together with their cells.
create function public.set_rotation_workshops(p_room_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.rotation_workshops where room_id <> all (coalesce(p_room_ids, '{}'));
  insert into public.rotation_workshops (room_id, position)
  select room_id, ordinality::smallint
  from unnest(coalesce(p_room_ids, '{}')) with ordinality as listed (room_id, ordinality)
  on conflict (room_id) do update set position = excluded.position;
end;
$$;

revoke execute on function public.set_rotation_workshops(uuid[]) from public, anon;
grant execute on function public.set_rotation_workshops(uuid[]) to authenticated;

-- Sets the current rotation week and records when, for the "set the week" reminder.
create function public.set_rotation_week(p_week smallint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.rotation_state set current_week = p_week, set_at = now() where id;
end;
$$;

revoke execute on function public.set_rotation_week(smallint) from public, anon;
grant execute on function public.set_rotation_week(smallint) to authenticated;

alter table public.participant_groups enable row level security;
alter table public.rotation_weeks enable row level security;
alter table public.rotation_workshops enable row level security;
alter table public.rotation_slots enable row level security;
alter table public.rotation_state enable row level security;

-- participant_groups: everyone reads, the admin writes.
create policy participant_groups_select_all on public.participant_groups
  for select to authenticated
  using (true);

create policy participant_groups_insert_admin on public.participant_groups
  for insert to authenticated
  with check ((select public.is_admin()));

create policy participant_groups_update_admin on public.participant_groups
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy participant_groups_delete_admin on public.participant_groups
  for delete to authenticated
  using ((select public.is_admin()));

-- rotation_weeks: everyone reads, the admin adds and removes weeks.
create policy rotation_weeks_select_all on public.rotation_weeks
  for select to authenticated
  using (true);

create policy rotation_weeks_insert_admin on public.rotation_weeks
  for insert to authenticated
  with check ((select public.is_admin()));

create policy rotation_weeks_delete_admin on public.rotation_weeks
  for delete to authenticated
  using ((select public.is_admin()));

-- rotation_workshops: everyone reads, the admin writes.
create policy rotation_workshops_select_all on public.rotation_workshops
  for select to authenticated
  using (true);

create policy rotation_workshops_insert_admin on public.rotation_workshops
  for insert to authenticated
  with check ((select public.is_admin()));

create policy rotation_workshops_update_admin on public.rotation_workshops
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy rotation_workshops_delete_admin on public.rotation_workshops
  for delete to authenticated
  using ((select public.is_admin()));

-- rotation_slots: everyone reads, the admin replaces cells (insert and delete only).
create policy rotation_slots_select_all on public.rotation_slots
  for select to authenticated
  using (true);

create policy rotation_slots_insert_admin on public.rotation_slots
  for insert to authenticated
  with check ((select public.is_admin()));

create policy rotation_slots_delete_admin on public.rotation_slots
  for delete to authenticated
  using ((select public.is_admin()));

-- rotation_state: everyone reads, the admin updates the single row.
create policy rotation_state_select_all on public.rotation_state
  for select to authenticated
  using (true);

create policy rotation_state_update_admin on public.rotation_state
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Grants match the policies: nothing for anon, no truncate (it ignores RLS).
revoke all on public.participant_groups, public.rotation_weeks, public.rotation_workshops,
  public.rotation_slots, public.rotation_state from anon, authenticated;
grant select, insert, update, delete on public.participant_groups, public.rotation_workshops to authenticated;
grant select, insert, delete on public.rotation_weeks, public.rotation_slots to authenticated;
grant select, update on public.rotation_state to authenticated;
