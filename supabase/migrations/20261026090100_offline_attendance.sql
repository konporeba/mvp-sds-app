-- Offline-safe attendance marks (S-06), part 2: a mark carries the time it was tapped.
--
-- set_attendance_at(participant, room, status, tapped_at) works like set_attendance() but
-- records the mark for the Warsaw day of the tap and stamps it with the tap time (never later
-- than the server clock):
--   - a mark replaces the stored one only if it is not older (marked_at <= tap), so the
--     later tap wins whoever syncs first and replaying the same tap changes nothing;
--   - a clear (null status) deletes the day's mark only if it is not newer than the tap;
--   - a tap older than 3 days raises check_violation with the key attendance_too_old.
-- It returns the stored marked_at (the existing mark's when the tap lost), or null when the
-- day has no mark afterwards.
--
-- Marks and clears are accepted for today and the 3 days before (RLS). For today the room is
-- still the group's workshop in the current rotation week. The database keeps no history of
-- past weeks, so for an earlier day the room must be a workshop of the group in any week of
-- the plan.
--
-- Additive: set_attendance() stays for the code that is already deployed; today's writes pass
-- the wider policies unchanged.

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
      from public.rotation_state state
      join public.rotation_slots slot on slot.week = state.current_week
      where slot.group_id = participant.group_id and slot.room_id = new.room_id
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

create function public.set_attendance_at(
  p_participant_id uuid,
  p_room_id uuid,
  p_status public.attendance_status,
  p_tapped_at timestamptz
)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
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
    insert into public.attendance_marks (participant_id, day, status, room_id, marked_at)
    values (p_participant_id, tap_day, p_status, p_room_id, tapped)
    on conflict (participant_id, day) do update
    set status = excluded.status,
        room_id = excluded.room_id,
        marked_by = auth.uid(),
        marked_at = excluded.marked_at
    where public.attendance_marks.marked_at <= excluded.marked_at;
  end if;

  select marked_at into saved_at
  from public.attendance_marks
  where participant_id = p_participant_id and day = tap_day;
  return saved_at;
end;
$$;

revoke execute on function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz) from public, anon;
grant execute on function public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz) to authenticated;

drop policy attendance_marks_insert_today on public.attendance_marks;
drop policy attendance_marks_update_today on public.attendance_marks;
drop policy attendance_marks_delete_today on public.attendance_marks;

create policy attendance_marks_insert_window on public.attendance_marks
  for insert to authenticated
  with check (
    day between (select public.facility_today()) - 3 and (select public.facility_today())
    and marked_by = (select auth.uid())
  );

create policy attendance_marks_update_window on public.attendance_marks
  for update to authenticated
  using (day between (select public.facility_today()) - 3 and (select public.facility_today()))
  with check (
    day between (select public.facility_today()) - 3 and (select public.facility_today())
    and marked_by = (select auth.uid())
  );

create policy attendance_marks_delete_window on public.attendance_marks
  for delete to authenticated
  using (day between (select public.facility_today()) - 3 and (select public.facility_today()));
