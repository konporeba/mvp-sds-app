-- Late attendance correction: the admin fills in or fixes the marks of a past day.
--
--   rotation_week_on(day)            the rotation week a date falls in, counted from today's anchor
--                                    (current_rotation_week() is now rotation_week_on(today)). A
--                                    correction of the week re-anchors, so for earlier days this is
--                                    a best guess; the monthly totals do not depend on it.
--   workshop_on(group, day)          the group's workshop that day: its cell in that day's week,
--                                    else its cell this week, else null.
--   attendance_correction_window_start()
--                                    the first day the admin may correct: the 1st of the previous
--                                    Warsaw month. The window runs from there to today, weekdays only.
--   admin_set_attendance(...)        the admin's correction for one participant and day. Security
--                                    definer, checks is_admin() itself; stores that day's workshop,
--                                    marked_by = the admin and marked_at = now(), so it beats any
--                                    older queued tap that arrives afterwards. A null status clears.
--                                    Never before the day the participant was added (created_at,
--                                    Warsaw). With p_only_unmarked it only fills in a missing mark
--                                    ("Pozostali obecni" on a screen that may be out of date).
--   admin_set_attendance_many(...)   the same for a list of marks in one call and one transaction,
--                                    answering each mark on its own (the Worker makes one request).
--   attendance_day(day)              the correction screen's list (admin only).
--   attendance_month_days(month)     per weekday of a month up to today: present, absent and still
--                                    unmarked counts, and whether the day can be corrected (admin only).
--
-- A participant can be marked on a day when they are active, were added on or before it and their
-- group has a workshop that day (workshop_on); the list, the month's counts and the writer agree.
--
-- Additive: current_rotation_week() keeps its signature and result, so the deployed code is
-- unaffected. check_attendance_mark() is unchanged: it refuses archived participants, and for a
-- past day accepts any of the group's cells, which that day's workshop always is.

-- The rotation week a date falls in, or null when no anchor is set or the plan has no weeks.
-- Mondays differ by whole multiples of 7, so the division is exact also before the anchor.
create function public.rotation_week_on(p_day date)
returns smallint
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when state.anchor_week is null or state.anchor_monday is null or weeks.n = 0 then null
    else (
      (
        (state.anchor_week - 1 + (public.week_monday(p_day) - state.anchor_monday) / 7) % weeks.n
        + weeks.n
      ) % weeks.n + 1
    )::smallint
  end
  from public.rotation_state state
  cross join (select count(*)::int as n from public.rotation_weeks) weeks
  where state.id
$$;

revoke execute on function public.rotation_week_on(date) from public, anon;
grant execute on function public.rotation_week_on(date) to authenticated;

create or replace function public.current_rotation_week()
returns smallint
language sql
stable
security invoker
set search_path = ''
as $$
  select public.rotation_week_on(public.facility_today())
$$;

-- The group's workshop on a day: its cell in that day's week, else this week's, else null.
create function public.workshop_on(p_group_id uuid, p_day date)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select slot.room_id from public.rotation_slots slot
     where slot.group_id = p_group_id and slot.week = public.rotation_week_on(p_day)),
    (select slot.room_id from public.rotation_slots slot
     where slot.group_id = p_group_id and slot.week = public.current_rotation_week())
  )
$$;

revoke execute on function public.workshop_on(uuid, date) from public, anon;
grant execute on function public.workshop_on(uuid, date) to authenticated;

-- The first day the admin may correct: the 1st of the previous Warsaw month.
create function public.attendance_correction_window_start()
returns date
language sql
stable
security invoker
set search_path = ''
as $$
  select date_trunc('month', public.facility_today() - interval '1 month')::date
$$;

revoke execute on function public.attendance_correction_window_start() from public, anon;
grant execute on function public.attendance_correction_window_start() to authenticated;

-- The admin's correction of one participant's mark on a day (p_status null clears it). Returns
-- when the mark was made, or null when cleared. With p_only_unmarked a day that already has a mark
-- is left as it is (attendance_already_marked).
create function public.admin_set_attendance(
  p_participant_id uuid,
  p_day date,
  p_status public.attendance_status,
  p_absence_reason public.absence_reason default null,
  p_only_unmarked boolean default false
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  reason public.absence_reason := case when p_status = 'absent' then p_absence_reason end;
  participant public.participants;
  room uuid;
  saved_at timestamptz;
begin
  if caller is null or not (select public.is_admin()) then
    raise exception 'only the admin may correct attendance' using errcode = '42501';
  end if;
  if p_day is null or p_day > public.facility_today() or p_day < public.attendance_correction_window_start() then
    raise exception 'attendance_day_outside_window' using errcode = 'check_violation';
  end if;
  if extract(isodow from p_day) > 5 then
    raise exception 'attendance_day_weekend' using errcode = 'check_violation';
  end if;

  -- An archived participant's marks stay as they are: no new mark and no clear.
  select * into participant from public.participants where id = p_participant_id;
  if not found then
    raise exception 'participant not found' using errcode = '23503';
  end if;
  if participant.archived_at is not null then
    raise exception 'attendance_participant_archived' using errcode = 'check_violation';
  end if;

  if p_status is null then
    delete from public.attendance_marks where participant_id = p_participant_id and day = p_day;
    return null;
  end if;

  if (participant.created_at at time zone 'Europe/Warsaw')::date > p_day then
    raise exception 'attendance_before_joining' using errcode = 'check_violation';
  end if;
  room := case when participant.group_id is not null then public.workshop_on(participant.group_id, p_day) end;
  if room is null then
    raise exception 'attendance_no_workshop' using errcode = 'check_violation';
  end if;

  if p_only_unmarked then
    insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id, marked_by, marked_at)
    values (p_participant_id, p_day, p_status, reason, room, caller, now())
    on conflict (participant_id, day) do nothing
    returning marked_at into saved_at;
    if saved_at is null then
      raise exception 'attendance_already_marked' using errcode = 'check_violation';
    end if;
    return saved_at;
  end if;

  insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id, marked_by, marked_at)
  values (p_participant_id, p_day, p_status, reason, room, caller, now())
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

revoke execute on function public.admin_set_attendance(uuid, date, public.attendance_status, public.absence_reason, boolean) from public, anon;
grant execute on function public.admin_set_attendance(uuid, date, public.attendance_status, public.absence_reason, boolean) to authenticated;

-- The admin's corrections for one day in one call: p_marks is a JSON array of
-- {"participantId", "status", "absenceReason"} (status null clears). Each mark is applied on its
-- own, as admin_set_attendance() would, and answered in order with its error (null when saved):
-- one refused mark leaves the others saved. Security invoker: the per-mark function checks the
-- caller and does the writing.
create function public.admin_set_attendance_many(
  p_day date,
  p_marks jsonb,
  p_only_unmarked boolean default false
)
returns table (participant_id text, error_code text, error_message text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  mark jsonb;
begin
  if auth.uid() is null or not (select public.is_admin()) then
    raise exception 'only the admin may correct attendance' using errcode = '42501';
  end if;
  if jsonb_typeof(p_marks) is distinct from 'array' then
    raise exception 'p_marks must be a JSON array' using errcode = '22023';
  end if;

  for mark in
    select e.value from jsonb_array_elements(p_marks) with ordinality as e(value, position) order by e.position
  loop
    participant_id := mark ->> 'participantId';
    error_code := null;
    error_message := null;
    begin
      perform public.admin_set_attendance(
        (mark ->> 'participantId')::uuid,
        p_day,
        (mark ->> 'status')::public.attendance_status,
        (mark ->> 'absenceReason')::public.absence_reason,
        p_only_unmarked
      );
    exception when others then
      error_code := sqlstate;
      error_message := sqlerrm;
    end;
    return next;
  end loop;
end;
$$;

revoke execute on function public.admin_set_attendance_many(date, jsonb, boolean) from public, anon;
grant execute on function public.admin_set_attendance_many(date, jsonb, boolean) to authenticated;

-- The correction screen's list for a day: every active participant added on or before it, plus
-- anyone with a mark that day (archived or not). The room is the stored mark's room, else the
-- group's workshop that day.
create function public.attendance_day(p_day date)
returns table (
  participant_id uuid,
  first_name text,
  last_name text,
  archived boolean,
  group_id uuid,
  group_name text,
  room_id uuid,
  room_name text,
  status public.attendance_status,
  absence_reason public.absence_reason,
  marked_at timestamptz,
  marked_by_first_name text,
  marked_by_last_name text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'only the admin may read the attendance of a day' using errcode = '42501';
  end if;

  return query
  with listed as (
    select
      p.id,
      p.first_name,
      p.last_name,
      p.archived_at is not null as archived,
      p.group_id,
      m.status,
      m.absence_reason,
      m.marked_at,
      m.marked_by,
      coalesce(m.room_id, case when p.group_id is not null then public.workshop_on(p.group_id, p_day) end) as room_id
    from public.participants p
    left join public.attendance_marks m on m.participant_id = p.id and m.day = p_day
    where (p.archived_at is null and (p.created_at at time zone 'Europe/Warsaw')::date <= p_day)
       or m.participant_id is not null
  )
  select
    l.id,
    l.first_name,
    l.last_name,
    l.archived,
    l.group_id,
    g.name,
    l.room_id,
    r.name,
    l.status,
    l.absence_reason,
    l.marked_at,
    pr.first_name,
    pr.last_name
  from listed l
  left join public.participant_groups g on g.id = l.group_id
  left join public.rooms r on r.id = l.room_id
  left join public.profiles pr on pr.id = l.marked_by;
end;
$$;

revoke execute on function public.attendance_day(date) from public, anon;
grant execute on function public.attendance_day(date) to authenticated;

-- Per weekday of the month containing p_month, up to today: marks by status, participants who could
-- be marked that day (active, added by then, their group has a workshop that day) but are not, and
-- whether the admin may correct the day.
create function public.attendance_month_days(p_month date)
returns table (
  day date,
  present integer,
  absent integer,
  unmarked integer,
  editable boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  month_start date := date_trunc('month', p_month)::date;
  month_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  today date := public.facility_today();
  window_start date := public.attendance_correction_window_start();
begin
  if not (select public.is_admin()) then
    raise exception 'only the admin may read the attendance of a month' using errcode = '42501';
  end if;

  return query
  with days as (
    select d::date as day
    from generate_series(month_start, least(month_end, today), interval '1 day') d
    where extract(isodow from d) < 6
  ),
  active as (
    select p.id, p.group_id, (p.created_at at time zone 'Europe/Warsaw')::date as joined
    from public.participants p
    where p.archived_at is null and p.group_id is not null
  )
  select
    days.day,
    (select count(*) from public.attendance_marks m where m.day = days.day and m.status = 'present')::integer,
    (select count(*) from public.attendance_marks m where m.day = days.day and m.status = 'absent')::integer,
    (select count(*) from active
     where active.joined <= days.day
       and public.workshop_on(active.group_id, days.day) is not null
       and not exists (
         select 1 from public.attendance_marks m where m.day = days.day and m.participant_id = active.id
       ))::integer,
    days.day >= window_start
  from days
  order by days.day;
end;
$$;

revoke execute on function public.attendance_month_days(date) from public, anon;
grant execute on function public.attendance_month_days(date) to authenticated;
