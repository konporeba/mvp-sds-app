-- check_rotation_workshop() read the room without a lock, so adding a workshop to the plan
-- while the same room was being archived in a concurrent transaction could commit both and
-- leave a plan column on an archived workshop (the race 20261024202429 closed for caregiver
-- workshops). Reading the room `for share` makes the archive wait for the column (and then
-- refuse with room_archive_in_rotation), and the column wait for the archive (and then
-- refuse with rotation_room_archived). Same signature, so the trigger and the revoked
-- EXECUTE privilege stay as they are.
create or replace function public.check_rotation_workshop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  workshop public.rooms;
begin
  select * into workshop from public.rooms where id = new.room_id for share;
  if workshop.kind <> 'workshop' then
    raise exception 'rotation_room_not_workshop' using errcode = 'check_violation';
  end if;
  if workshop.archived_at is not null then
    raise exception 'rotation_room_archived' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
