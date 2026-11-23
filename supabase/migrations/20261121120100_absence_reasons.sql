-- The type of an absence: sick leave (chorobowe), excused (usprawiedliwione) or other (inne).
--
--   attendance_marks.absence_reason  set only on an absent mark (a check keeps it null otherwise).
--                                     The app asks for it with every absent tap; it is null on
--                                     marks made before types existed and on taps queued on a
--                                     device before then and delivered later (they must not be
--                                     lost, so a missing type is accepted).
--
-- set_attendance() and set_attendance_at() take it as a last parameter with default null, so the
-- deployed code, which calls them without it, keeps working: an absence it records has no type.
-- A mark that is not absent stores no type whatever is passed. Replacing a mark replaces its type,
-- so re-marking someone absent with another type changes it, and the later tap still wins.
--
-- monthly_attendance_totals() adds the absent days by type (sick_days, excused_days, other_days);
-- absent_days still counts every absent day, typed or not. Its existing columns are unchanged.

create type public.absence_reason as enum ('sick', 'excused', 'other');

alter table public.attendance_marks
  add column absence_reason public.absence_reason,
  add constraint attendance_marks_reason_only_when_absent check (absence_reason is null or status = 'absent');

comment on column public.attendance_marks.absence_reason is 'Type of an absent mark (sick, excused, other); null on present marks and on absences recorded before types existed.';

-- A new last parameter changes the signature: drop and recreate (in this one transaction).
drop function public.set_attendance(uuid, uuid, public.attendance_status);
drop function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz);

-- Marks today's attendance (p_status null clears it). Returns when the mark was made, or null
-- when cleared.
create function public.set_attendance(
  p_participant_id uuid,
  p_room_id uuid,
  p_status public.attendance_status,
  p_absence_reason public.absence_reason default null
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := public.require_staff();
  reason public.absence_reason := case when p_status = 'absent' then p_absence_reason end;
  saved_at timestamptz;
begin
  if p_status is null then
    delete from public.attendance_marks
    where participant_id = p_participant_id and day = public.facility_today();
    return null;
  end if;

  insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id, marked_by, marked_at)
  values (p_participant_id, public.facility_today(), p_status, reason, p_room_id, caller, now())
  on conflict (participant_id, day) do update
  set status = excluded.status,
      absence_reason = excluded.absence_reason,
      room_id = excluded.room_id,
      marked_by = excluded.marked_by,
      marked_at = excluded.marked_at
  returning marked_at into saved_at;

  return saved_at;
end;
$$;

-- A queued tap: the mark for the day it was tapped (today or up to 3 days back); the later tap wins.
create function public.set_attendance_at(
  p_participant_id uuid,
  p_room_id uuid,
  p_status public.attendance_status,
  p_tapped_at timestamptz,
  p_absence_reason public.absence_reason default null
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
  reason public.absence_reason := case when p_status = 'absent' then p_absence_reason end;
  saved_at timestamptz;
begin
  if tap_day < public.facility_today() - 3 then
    raise exception 'attendance_too_old' using errcode = 'check_violation';
  end if;

  if p_status is null then
    delete from public.attendance_marks
    where participant_id = p_participant_id and day = tap_day and marked_at <= tapped;
  else
    insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id, marked_by, marked_at)
    values (p_participant_id, tap_day, p_status, reason, p_room_id, caller, tapped)
    on conflict (participant_id, day) do update
    set status = excluded.status,
        absence_reason = excluded.absence_reason,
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

revoke execute on function public.set_attendance(uuid, uuid, public.attendance_status, public.absence_reason) from public, anon;
grant execute on function public.set_attendance(uuid, uuid, public.attendance_status, public.absence_reason) to authenticated;
revoke execute on function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz, public.absence_reason) from public, anon;
grant execute on function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz, public.absence_reason) to authenticated;

-- New output columns change the return type: drop and recreate.
drop function public.monthly_attendance_totals(date);

create function public.monthly_attendance_totals(p_month date)
returns table (
  participant_id uuid,
  first_name text,
  last_name text,
  group_id uuid,
  group_name text,
  present_days integer,
  absent_days integer,
  sick_days integer,
  excused_days integer,
  other_days integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  month_start date := date_trunc('month', p_month)::date;
  month_end date := (date_trunc('month', p_month) + interval '1 month')::date;
begin
  if not (select public.is_admin()) then
    raise exception 'only the admin may read attendance totals' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.first_name,
    p.last_name,
    p.group_id,
    g.name,
    (count(m.day) filter (where m.status = 'present'))::integer,
    (count(m.day) filter (where m.status = 'absent'))::integer,
    (count(m.day) filter (where m.absence_reason = 'sick'))::integer,
    (count(m.day) filter (where m.absence_reason = 'excused'))::integer,
    (count(m.day) filter (where m.absence_reason = 'other'))::integer
  from public.participants p
  left join public.participant_groups g on g.id = p.group_id
  left join public.attendance_marks m
    on m.participant_id = p.id and m.day >= month_start and m.day < month_end
  group by p.id, p.first_name, p.last_name, p.group_id, g.name, p.archived_at
  having p.archived_at is null or count(m.day) > 0;
end;
$$;

revoke execute on function public.monthly_attendance_totals(date) from public, anon;
grant execute on function public.monthly_attendance_totals(date) to authenticated;
