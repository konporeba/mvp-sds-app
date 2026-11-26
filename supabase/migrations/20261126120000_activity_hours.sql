-- Activity hours ("Godziny zajęć"): when activities start and end on each weekday. A slot is for
-- one room (a workshop, the general hall, a specialist, an activity outside the facility), for
-- every workshop at once (each group in its own workshop that week), or for the whole facility
-- (e.g. lunch). Weekdays are ISO, Monday = 1 … Friday = 5; times are Warsaw wall-clock times.
-- Everyone reads; only the admin writes. Expand-only: the deployed code does not read it yet.

create table public.activity_hours (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null check (weekday between 1 and 5),
  starts_at time not null,
  ends_at time not null,
  scope text not null check (scope in ('room', 'workshops', 'facility')),
  room_id uuid references public.rooms (id) on delete restrict,
  title text check (title is null or (title = btrim(title) and char_length(title) between 1 and 80)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_hours_times check (ends_at > starts_at),
  -- A room slot names its room; the other two never do. The whole facility needs a name (e.g. "Obiad").
  constraint activity_hours_scope check (
    (scope = 'room' and room_id is not null)
    or (scope = 'workshops' and room_id is null)
    or (scope = 'facility' and room_id is null and title is not null)
  )
);

comment on table public.activity_hours is 'When activities start and end on each weekday (1 = Monday … 5 = Friday), per room, for all workshops or for the whole facility. Everyone reads; only the admin writes.';

create index activity_hours_weekday_idx on public.activity_hours (weekday, starts_at);
create index activity_hours_room_idx on public.activity_hours (room_id) where room_id is not null;

alter table public.activity_hours enable row level security;

revoke all on public.activity_hours from anon, authenticated;
grant select on public.activity_hours to authenticated;
grant insert (weekday, starts_at, ends_at, scope, room_id, title) on public.activity_hours to authenticated;
grant update (weekday, starts_at, ends_at, scope, room_id, title) on public.activity_hours to authenticated;
grant delete on public.activity_hours to authenticated;

create policy activity_hours_select_all on public.activity_hours
  for select to authenticated
  using (true);

create policy activity_hours_insert_admin on public.activity_hours
  for insert to authenticated
  with check ((select public.is_admin()));

create policy activity_hours_update_admin on public.activity_hours
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy activity_hours_delete_admin on public.activity_hours
  for delete to authenticated
  using ((select public.is_admin()));

create function public.touch_activity_hours()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.touch_activity_hours() from public, anon, authenticated;

create trigger activity_hours_touch
  before update on public.activity_hours
  for each row execute function public.touch_activity_hours();

-- Copies one weekday's hours onto other weekdays, replacing what those days had, in one
-- transaction. Security invoker: RLS decides, so only the admin can run it to any effect (a
-- caregiver's delete matches nothing and their insert is refused).
create function public.copy_activity_hours(source smallint, targets smallint[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  copied integer;
begin
  if source is null or source not between 1 and 5 then
    raise exception 'activity_hours_bad_day' using errcode = '22023';
  end if;
  targets := array(select distinct t from unnest(coalesce(targets, '{}')) as t where t <> source);
  if cardinality(targets) = 0 or exists (select 1 from unnest(targets) as t where t not between 1 and 5) then
    raise exception 'activity_hours_bad_day' using errcode = '22023';
  end if;
  if not (select public.is_admin()) then
    raise exception 'activity_hours_admin_only' using errcode = '42501';
  end if;

  delete from public.activity_hours where weekday = any (targets);
  insert into public.activity_hours (weekday, starts_at, ends_at, scope, room_id, title)
  select t, h.starts_at, h.ends_at, h.scope, h.room_id, h.title
    from public.activity_hours h
    cross join unnest(targets) as t
   where h.weekday = source;
  get diagnostics copied = row_count;
  return copied;
end;
$$;

revoke execute on function public.copy_activity_hours(smallint, smallint[]) from public, anon;
grant execute on function public.copy_activity_hours(smallint, smallint[]) to authenticated;
