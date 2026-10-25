-- Shared calendar (S-08), database part.
--
--   calendar_events  the facility's events: title, a date, optional start and end time (Warsaw
--                    wall-clock time, no zone stored) and an optional note. Everyone reads; only
--                    the admin writes.
--   calendar_seen    one row per user: when they last opened the calendar.
--   new_calendar_events  the events that are new for the signed-in user.
--
-- Announcing is decided here, not by the client. A trigger stamps announced_at / announced_by /
-- announce_kind when an event is created for today or later, and again when its date or time
-- changes to today or later (kind 'changed'); that also clears notified_at and email_failed, the
-- bookkeeping of the email sent by the app. Editing only the title or note, deleting, or dating an
-- event in the past announces nothing. No client can write the announce columns.
--
-- An event is new for a user when it was announced after they last opened the calendar (or, with
-- no row yet, after their profile was created), by someone else, and has not happened yet.
--
-- Additive only: the deployed code ignores all of it.

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (title = btrim(title) and char_length(title) between 1 and 120),
  starts_on date not null,
  starts_at time,
  ends_at time,
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  announced_at timestamptz,
  announced_by uuid references auth.users (id) on delete set null,
  announce_kind text check (announce_kind in ('new', 'changed')),
  notified_at timestamptz,
  email_failed integer not null default 0 check (email_failed >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_events_times check (ends_at is null or (starts_at is not null and ends_at > starts_at))
);

comment on table public.calendar_events is 'Calendar events. Everyone reads; only the admin writes. announced_* are set by a trigger; notified_at / email_failed record the email sent by the app.';

create index calendar_events_starts_on_idx on public.calendar_events (starts_on);

create table public.calendar_seen (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seen_at timestamptz not null
);

comment on table public.calendar_seen is 'When each user last opened the calendar. A user reads and writes only their own row.';

alter table public.calendar_events enable row level security;
alter table public.calendar_seen enable row level security;

revoke all on public.calendar_events from anon, authenticated;
revoke all on public.calendar_seen from anon, authenticated;

grant select on public.calendar_events to authenticated;
grant insert (title, starts_on, starts_at, ends_at, note) on public.calendar_events to authenticated;
grant update (title, starts_on, starts_at, ends_at, note, notified_at, email_failed) on public.calendar_events to authenticated;
grant delete on public.calendar_events to authenticated;

grant select on public.calendar_seen to authenticated;
grant insert (user_id, seen_at) on public.calendar_seen to authenticated;
grant update (seen_at) on public.calendar_seen to authenticated;

create policy calendar_events_select_all on public.calendar_events
  for select to authenticated
  using (true);

create policy calendar_events_insert_admin on public.calendar_events
  for insert to authenticated
  with check ((select public.is_admin()));

create policy calendar_events_update_admin on public.calendar_events
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy calendar_events_delete_admin on public.calendar_events
  for delete to authenticated
  using ((select public.is_admin()));

create policy calendar_seen_select_own on public.calendar_seen
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy calendar_seen_insert_own on public.calendar_seen
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy calendar_seen_update_own on public.calendar_seen
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.set_calendar_event_announce()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.announced_at := null;
    new.announced_by := null;
    new.announce_kind := null;
    if new.starts_on >= public.facility_today() then
      new.announced_at := now();
      new.announced_by := auth.uid();
      new.announce_kind := 'new';
    end if;
    return new;
  end if;

  -- The announce columns and the author are never taken from the statement.
  new.created_by := old.created_by;
  new.announced_at := old.announced_at;
  new.announced_by := old.announced_by;
  new.announce_kind := old.announce_kind;

  if (new.title, new.starts_on, new.starts_at, new.ends_at, new.note)
     is distinct from (old.title, old.starts_on, old.starts_at, old.ends_at, old.note) then
    new.updated_at := now();
  end if;

  if (new.starts_on, new.starts_at, new.ends_at) is distinct from (old.starts_on, old.starts_at, old.ends_at)
     and new.starts_on >= public.facility_today() then
    new.announced_at := now();
    new.announced_by := auth.uid();
    -- An event that was never announced (dated in the past) is news to everyone, not a change.
    new.announce_kind := case when old.announced_at is null then 'new' else 'changed' end;
    new.notified_at := null;
    new.email_failed := 0;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_calendar_event_announce() from public, anon, authenticated;

create trigger calendar_events_announce
  before insert or update on public.calendar_events
  for each row execute function public.set_calendar_event_announce();

create view public.new_calendar_events
with (security_invoker = true)
as
select e.*
from public.calendar_events e
where e.announced_at is not null
  and e.starts_on >= public.facility_today()
  and e.announced_by is distinct from (select auth.uid())
  and e.announced_at > coalesce(
    (select s.seen_at from public.calendar_seen s where s.user_id = (select auth.uid())),
    (select p.created_at from public.profiles p where p.id = (select auth.uid())),
    'infinity'::timestamptz
  );

revoke all on public.new_calendar_events from anon, authenticated;
grant select on public.new_calendar_events to authenticated;

-- The signed-in user has now seen everything announced so far.
create function public.mark_calendar_seen()
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.calendar_seen (user_id, seen_at)
  values ((select auth.uid()), now())
  on conflict (user_id) do update set seen_at = excluded.seen_at;
$$;

revoke execute on function public.mark_calendar_seen() from public, anon;
grant execute on function public.mark_calendar_seen() to authenticated;
