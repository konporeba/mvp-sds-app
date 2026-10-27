-- Attendance marks are written only through set_attendance() and set_attendance_at().
--
-- Until now both functions were security invoker, so authenticated also held insert, update and
-- delete on attendance_marks, and a direct API call could skip their rules: set marked_at in the
-- future (no later tap or clear could then replace the mark) or delete a newer mark. Now the
-- functions are security definer and the table has no write grant for any API role.
--
-- Inside the functions (they run as their owner, so RLS no longer applies) the rules the write
-- policies held are checked explicitly:
--   - the caller is a signed-in user with a profile (admin or caregiver), else 42501;
--   - set_attendance() writes today's mark only; set_attendance_at() today or up to 3 days back
--     (attendance_too_old), with a future tap set to the server clock, as before;
--   - marked_by is the caller.
-- check_attendance_mark() still decides the room, as before.
--
-- participant_moves keeps its direct insert (moves are inserted by the app), but moved_at, the
-- time the row reached the server, is now always the server's: the tap trigger sets it.
--
-- The deployed code writes marks only through the two functions (same signatures, same results)
-- and never sends moved_at, so it keeps working.

create or replace function public.require_staff()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null or not exists (select 1 from public.profiles where id = caller) then
    raise exception 'staff_only' using errcode = '42501';
  end if;
  return caller;
end;
$$;

revoke execute on function public.require_staff() from public, anon, authenticated;

create or replace function public.set_attendance(
  p_participant_id uuid,
  p_room_id uuid,
  p_status public.attendance_status
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := public.require_staff();
  saved_at timestamptz;
begin
  if p_status is null then
    delete from public.attendance_marks
    where participant_id = p_participant_id and day = public.facility_today();
    return null;
  end if;

  insert into public.attendance_marks (participant_id, day, status, room_id, marked_by, marked_at)
  values (p_participant_id, public.facility_today(), p_status, p_room_id, caller, now())
  on conflict (participant_id, day) do update
  set status = excluded.status,
      room_id = excluded.room_id,
      marked_by = excluded.marked_by,
      marked_at = excluded.marked_at
  returning marked_at into saved_at;

  return saved_at;
end;
$$;

create or replace function public.set_attendance_at(
  p_participant_id uuid,
  p_room_id uuid,
  p_status public.attendance_status,
  p_tapped_at timestamptz
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := public.require_staff();
  tapped timestamptz := least(coalesce(p_tapped_at, now()), now());
  tap_day date := (least(coalesce(p_tapped_at, now()), now()) at time zone 'Europe/Warsaw')::date;
  saved_at timestamptz;
begin
  if tap_day < public.facility_today() - 3 then
    raise exception 'attendance_too_old' using errcode = 'check_violation';
  end if;

  if p_status is null then
    delete from public.attendance_marks
    where participant_id = p_participant_id and day = tap_day and marked_at <= tapped;
  else
    insert into public.attendance_marks (participant_id, day, status, room_id, marked_by, marked_at)
    values (p_participant_id, tap_day, p_status, p_room_id, caller, tapped)
    on conflict (participant_id, day) do update
    set status = excluded.status,
        room_id = excluded.room_id,
        marked_by = excluded.marked_by,
        marked_at = excluded.marked_at
    where public.attendance_marks.marked_at <= excluded.marked_at;
  end if;

  select marked_at into saved_at
  from public.attendance_marks
  where participant_id = p_participant_id and day = tap_day;
  return saved_at;
end;
$$;

-- create or replace keeps the existing grants; restated so this file shows who may call them.
revoke execute on function public.set_attendance(uuid, uuid, public.attendance_status) from public, anon;
grant execute on function public.set_attendance(uuid, uuid, public.attendance_status) to authenticated;
revoke execute on function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz) from public, anon;
grant execute on function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz) to authenticated;

drop policy attendance_marks_insert_window on public.attendance_marks;
drop policy attendance_marks_update_window on public.attendance_marks;
drop policy attendance_marks_delete_window on public.attendance_marks;

-- Reading stays as it was (attendance_marks_select_all); nothing else for any API role.
revoke insert, update, delete on public.attendance_marks from anon, authenticated;

comment on table public.attendance_marks is 'One attendance mark per participant per day, with the room it was made in. Every user reads; written only through set_attendance() (today) and set_attendance_at() (a queued tap). No row means not checked yet.';

create or replace function public.set_participant_move_tap()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.moved_at := now();
  new.tapped_at := least(coalesce(new.tapped_at, now()), now());
  new.day := (new.tapped_at at time zone 'Europe/Warsaw')::date;
  if new.day < public.facility_today() - 3 then
    raise exception 'move_too_old' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
