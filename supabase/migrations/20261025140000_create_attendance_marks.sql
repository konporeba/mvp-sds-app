-- Workshop attendance (S-04).
--
--   attendance_marks  one row per participant per day: present or absent, the room the mark
--                     was made in, who made it and when. No row means "not checked yet";
--                     clearing a mark deletes the row. The latest write wins.
--
-- Every user reads all marks. Admin and caregivers write alike, but only for today (Warsaw
-- time) and only as themselves. A trigger refuses any room other than the participant's
-- group's workshop in the current rotation week, so the stored room is the participant's
-- "own workshop" by construction (what the monthly totals count).
--
-- Writes go through set_attendance(), a security invoker function, so RLS still applies.
--
-- Rule violations raise check_violation (23514) with a stable message key that the app maps
-- to a Polish message: attendance_participant_archived, attendance_room_not_current.
--
-- Tables that reference participants and rooms use on delete restrict, so deleting a
-- participant or room that has marks fails; marked_by is set to null when an account is
-- deleted, and the mark stays.

create type public.attendance_status as enum ('present', 'absent');

-- The facility's calendar date. The database runs on UTC, the facility on Warsaw time.
create function public.facility_today()
returns date
language sql
stable
security invoker
set search_path = ''
as $$
  select (now() at time zone 'Europe/Warsaw')::date
$$;

revoke execute on function public.facility_today() from public, anon;
grant execute on function public.facility_today() to authenticated;

create table public.attendance_marks (
  participant_id uuid not null references public.participants (id) on delete restrict,
  day date not null default public.facility_today(),
  status public.attendance_status not null,
  room_id uuid not null references public.rooms (id) on delete restrict,
  marked_by uuid default auth.uid() references public.profiles (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (participant_id, day)
);

comment on table public.attendance_marks is 'One attendance mark per participant per day, with the room it was made in. Every user reads; any staff member writes, for today only. No row means not checked yet.';

create index attendance_marks_day_room_id_idx on public.attendance_marks (day, room_id);
create index attendance_marks_room_id_idx on public.attendance_marks (room_id);
create index attendance_marks_marked_by_idx on public.attendance_marks (marked_by);

-- The participant is active and the room is their group's workshop in the current rotation
-- week. Security definer so the check sees the rotation whoever writes.
create function public.check_attendance_mark()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  participant public.participants;
begin
  select * into participant from public.participants where id = new.participant_id;
  if participant.archived_at is not null then
    raise exception 'attendance_participant_archived' using errcode = 'check_violation';
  end if;

  if participant.group_id is null or not exists (
    select 1
    from public.rotation_state state
    join public.rotation_slots slot on slot.week = state.current_week
    where slot.group_id = participant.group_id and slot.room_id = new.room_id
  ) then
    raise exception 'attendance_room_not_current' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_attendance_mark() from public, anon, authenticated;

-- Not on marked_by: deleting an account nulls it, which must work whatever the week is now.
create trigger attendance_marks_check
  before insert or update of participant_id, room_id, status on public.attendance_marks
  for each row execute function public.check_attendance_mark();

-- Marks today's attendance (p_status null clears it). Returns when the mark was made, or
-- null when cleared. Security invoker: RLS applies.
create function public.set_attendance(
  p_participant_id uuid,
  p_room_id uuid,
  p_status public.attendance_status
)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved_at timestamptz;
begin
  if p_status is null then
    delete from public.attendance_marks
    where participant_id = p_participant_id and day = public.facility_today();
    return null;
  end if;

  insert into public.attendance_marks (participant_id, status, room_id)
  values (p_participant_id, p_status, p_room_id)
  on conflict (participant_id, day) do update
  set status = excluded.status,
      room_id = excluded.room_id,
      marked_by = auth.uid(),
      marked_at = now()
  returning marked_at into saved_at;

  return saved_at;
end;
$$;

revoke execute on function public.set_attendance(uuid, uuid, public.attendance_status) from public, anon;
grant execute on function public.set_attendance(uuid, uuid, public.attendance_status) to authenticated;

alter table public.attendance_marks enable row level security;

create policy attendance_marks_select_all on public.attendance_marks
  for select to authenticated
  using (true);

create policy attendance_marks_insert_today on public.attendance_marks
  for insert to authenticated
  with check (day = (select public.facility_today()) and marked_by = (select auth.uid()));

create policy attendance_marks_update_today on public.attendance_marks
  for update to authenticated
  using (day = (select public.facility_today()))
  with check (day = (select public.facility_today()) and marked_by = (select auth.uid()));

create policy attendance_marks_delete_today on public.attendance_marks
  for delete to authenticated
  using (day = (select public.facility_today()));

-- Grants match the policies: nothing for anon, no truncate (it ignores RLS).
revoke all on public.attendance_marks from anon, authenticated;
grant select, insert, update, delete on public.attendance_marks to authenticated;
