-- Live participant moves (S-05).
--
--   participant_moves  an append-only log of moves: every time a caregiver sends a participant
--                      to a room, or brings them back, one row is added. A null room means
--                      "back to the plan". A participant's location today is their newest row
--                      for today (highest id); with none, the plan decides (their group's
--                      workshop in the current rotation week).
--
-- Every user reads all moves. Admin and caregivers write alike, but only for today (Warsaw
-- time) and only as themselves. Rows are never updated or deleted, so simultaneous moves keep
-- both rows and the newest wins; the table has no update or delete grant at all.
--
-- Rule violations raise check_violation (23514) with a stable message key that the app maps
-- to a Polish message: move_participant_archived, move_room_archived.
--
-- Tables that reference participants and rooms use on delete restrict, so deleting a
-- participant or room that has moves fails; moved_by is set to null when an account is
-- deleted, and the move stays.
--
-- participant_moves and attendance_marks join the Realtime publication: the app uses their
-- change events only as a signal to refetch.

create table public.participant_moves (
  id bigint generated always as identity primary key,
  participant_id uuid not null references public.participants (id) on delete restrict,
  room_id uuid references public.rooms (id) on delete restrict,
  day date not null default public.facility_today(),
  moved_by uuid default auth.uid() references public.profiles (id) on delete set null,
  moved_at timestamptz not null default now()
);

comment on table public.participant_moves is 'Append-only log of participant moves; a null room means back to the plan. Every user reads; any staff member inserts, for today only. A participant''s location is their newest move today, else the rotation plan.';

create index participant_moves_day_participant_id_id_idx on public.participant_moves (day, participant_id, id);
create index participant_moves_room_id_idx on public.participant_moves (room_id);
create index participant_moves_moved_by_idx on public.participant_moves (moved_by);

-- The participant is active and the room, if any, is not archived. Security definer so the
-- check sees archived rooms whoever writes.
create function public.check_participant_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select archived_at from public.participants where id = new.participant_id) is not null then
    raise exception 'move_participant_archived' using errcode = 'check_violation';
  end if;

  if new.room_id is not null
    and (select archived_at from public.rooms where id = new.room_id) is not null then
    raise exception 'move_room_archived' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_participant_move() from public, anon, authenticated;

create trigger participant_moves_check
  before insert on public.participant_moves
  for each row execute function public.check_participant_move();

alter table public.participant_moves enable row level security;

create policy participant_moves_select_all on public.participant_moves
  for select to authenticated
  using (true);

create policy participant_moves_insert_today on public.participant_moves
  for insert to authenticated
  with check (day = (select public.facility_today()) and moved_by = (select auth.uid()));

-- Grants match the policies: nothing for anon, no update, delete or truncate.
revoke all on public.participant_moves from anon, authenticated;
grant select, insert on public.participant_moves to authenticated;

-- Realtime change events for the live screens. Skipped where the publication is not provisioned.
do $$
declare
  live_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach live_table in array array['participant_moves', 'attendance_marks'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = live_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', live_table);
      end if;
    end loop;
  end if;
end;
$$;
