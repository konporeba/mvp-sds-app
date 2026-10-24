-- check_profile_workshop() read the room without a lock, so assigning a workshop while
-- the same room was being archived in a concurrent transaction could commit both and
-- leave a caregiver on an archived workshop. Reading the room `for share` makes an
-- archive wait for the assignment (its unassign trigger then sees and clears it), and
-- an assignment wait for the archive (the check then sees archived_at and refuses).
-- Same signature, so the trigger and the revoked EXECUTE privilege stay as they are.
create or replace function public.check_profile_workshop()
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

  select * into workshop from public.rooms where id = new.workshop_room_id for share;
  if workshop.kind <> 'workshop' then
    raise exception 'profile_room_not_workshop' using errcode = 'check_violation';
  end if;
  if workshop.archived_at is not null then
    raise exception 'profile_room_archived' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
