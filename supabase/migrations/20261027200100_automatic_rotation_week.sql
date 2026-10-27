-- The rotation week moves on by itself every Monday (Warsaw time).
--
-- The admin no longer sets the week each Monday. rotation_state keeps an anchor, "week
-- anchor_week started on anchor_monday", and public.current_rotation_week() counts the whole
-- weeks since then, wrapping from the last week back to week 1. The count never pauses:
-- closures count as weeks (the admin corrects the week by hand if a break should shift it).
--
-- Writing current_week (set_rotation_week(), the admin's correction) re-anchors: "this is week
-- N" from this week's Monday. Adding or removing a week keeps today's week where it is instead
-- of letting the new length shift it; removing today's week clears it, as before.
--
-- Additive: current_week and set_at stay, and every write still goes through current_week, so
-- the deployed code (which reads current_week) keeps working until it reads the computed week.

alter table public.rotation_state
  add column anchor_week smallint,
  add column anchor_monday date;

comment on column public.rotation_state.anchor_week is 'The week that started on anchor_monday; public.current_rotation_week() counts on from it.';
comment on column public.rotation_state.anchor_monday is 'The Monday anchor_week started (Warsaw calendar).';
comment on table public.rotation_state is 'Single row: the rotation anchor (week anchor_week started on anchor_monday; the current week is counted from it) and the last week set by hand. Every user reads; only the admin updates.';

-- The Monday of the week a date is in.
create function public.week_monday(p_day date)
returns date
language sql
immutable
security invoker
set search_path = ''
as $$
  select p_day - (extract(isodow from p_day)::int - 1)
$$;

revoke execute on function public.week_monday(date) from public, anon;
grant execute on function public.week_monday(date) to authenticated;

-- Today's rotation week, or null when no anchor is set or the plan has no weeks.
create function public.current_rotation_week()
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
        (state.anchor_week - 1 + (public.week_monday(public.facility_today()) - state.anchor_monday) / 7) % weeks.n
        + weeks.n
      ) % weeks.n + 1
    )::smallint
  end
  from public.rotation_state state
  cross join (select count(*)::int as n from public.rotation_weeks) weeks
  where state.id
$$;

revoke execute on function public.current_rotation_week() from public, anon;
grant execute on function public.current_rotation_week() to authenticated;

-- The week that was set by hand before this change started counting from the Monday it was set.
update public.rotation_state
set
  anchor_week = current_week,
  anchor_monday = public.week_monday(coalesce((set_at at time zone 'Europe/Warsaw')::date, public.facility_today()))
where id and current_week is not null;

-- Writing the week (by hand, or by the deployed code) re-anchors it to this week's Monday.
create function public.anchor_rotation_week()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.current_week is distinct from old.current_week or new.set_at is distinct from old.set_at then
    new.anchor_week := new.current_week;
    new.anchor_monday := case when new.current_week is null then null else public.week_monday(public.facility_today()) end;
  end if;
  return new;
end;
$$;

revoke execute on function public.anchor_rotation_week() from public, anon, authenticated;

create trigger rotation_state_anchor
  before update on public.rotation_state
  for each row execute function public.anchor_rotation_week();

-- A new or removed week changes the cycle's length, which would shift the counted week:
-- re-anchor today's week first (cleared when today's week is the one removed).
create function public.keep_rotation_week()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  today_week smallint := public.current_rotation_week();
begin
  if today_week is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' and old.number = today_week then
    today_week := null;
  end if;
  update public.rotation_state set current_week = today_week, set_at = now() where id;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.keep_rotation_week() from public, anon, authenticated;

create trigger rotation_weeks_keep_current
  before insert or delete on public.rotation_weeks
  for each row execute function public.keep_rotation_week();

-- Today's mark must be in the group's workshop for the counted week (was: the stored week).
create or replace function public.check_attendance_mark()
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

  if new.day = public.facility_today() then
    if participant.group_id is null or not exists (
      select 1
      from public.rotation_slots slot
      where slot.week = public.current_rotation_week()
        and slot.group_id = participant.group_id
        and slot.room_id = new.room_id
    ) then
      raise exception 'attendance_room_not_current' using errcode = 'check_violation';
    end if;
  elsif participant.group_id is null or not exists (
    select 1
    from public.rotation_slots slot
    where slot.group_id = participant.group_id and slot.room_id = new.room_id
  ) then
    raise exception 'attendance_room_not_current' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
