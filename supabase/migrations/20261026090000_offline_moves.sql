-- Offline-safe moves (S-06), part 1: moves carry the time they were tapped on the device.
--
--   tapped_at  when the caregiver tapped, by the device clock; the order of moves is
--              (tapped_at, id), so of two conflicting moves the later tap wins whoever syncs
--              first. A tap later than the server clock is set to the server clock. moved_at
--              stays the time the row reached the server.
--   client_id  a uuid made on the device for each queued move; a retry after a lost response
--              inserts nothing twice (insert ... on conflict (client_id) do nothing).
--
-- A move may arrive up to 3 days late (Warsaw dates) and is recorded for the day it was
-- tapped: the trigger derives `day` from `tapped_at`, so a caller cannot pick a day on its
-- own. Older taps raise check_violation with the key move_too_old.
--
-- Additive only: the deployed code, which sends neither column, keeps working. Still no
-- update, delete or truncate grant.

alter table public.participant_moves
  add column tapped_at timestamptz not null default now(),
  add column client_id uuid;

-- Existing moves keep their order: they were tapped when they arrived.
update public.participant_moves set tapped_at = moved_at;

create unique index participant_moves_client_id_key on public.participant_moves (client_id);

create index participant_moves_day_participant_id_tapped_at_idx
  on public.participant_moves (day, participant_id, tapped_at, id);

comment on column public.participant_moves.tapped_at is 'When the move was tapped, by the device clock (never later than the server clock). Moves are ordered by (tapped_at, id).';
comment on column public.participant_moves.client_id is 'Made on the device per queued move, so a retried move is inserted once.';

create function public.set_participant_move_tap()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.tapped_at := least(coalesce(new.tapped_at, now()), now());
  new.day := (new.tapped_at at time zone 'Europe/Warsaw')::date;
  if new.day < public.facility_today() - 3 then
    raise exception 'move_too_old' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.set_participant_move_tap() from public, anon, authenticated;

-- Runs after participant_moves_check (triggers fire by name).
create trigger participant_moves_tap
  before insert on public.participant_moves
  for each row execute function public.set_participant_move_tap();

drop policy participant_moves_insert_today on public.participant_moves;

create policy participant_moves_insert_window on public.participant_moves
  for insert to authenticated
  with check (
    day between (select public.facility_today()) - 3 and (select public.facility_today())
    and moved_by = (select auth.uid())
  );
