-- Decision and plan-evaluation reminders (S-07), database part.
--
--   deadline_reminders   one row per participant, deadline kind, stage and deadline date. A
--                        reminder is "open" while its due_date is still the participant's
--                        current date for that kind, so changing a date closes the old
--                        reminders and starts new ones; old rows stay as history. A stage that
--                        was already past when the date was first seen is stored as skipped.
--   reminder_runs        one row per completed run of the job: the heartbeat the dashboard
--                        checks, so a cron that stopped is visible.
--   open_deadline_reminders  the open reminders with the participant's name (admin only).
--
-- The job has no user session. It calls the four functions below as service_role, which is the
-- only role allowed to execute them; they are security definer, so the admin-only dates never
-- reach any other caller and the job never queries a table.
--
-- Rules (Warsaw dates): a month stage is due from "date minus one calendar month", a week stage
-- from "date minus 7 days". When both are past at once only the week stage is created.
--
-- Additive only: the deployed code ignores all of it.

create type public.reminder_kind as enum ('decision', 'plan_evaluation');
create type public.reminder_stage as enum ('month', 'week');

create table public.deadline_reminders (
  id bigint generated always as identity primary key,
  participant_id uuid not null references public.participants (id) on delete restrict,
  kind public.reminder_kind not null,
  stage public.reminder_stage not null,
  due_date date not null,
  skipped boolean not null default false,
  emailed_at timestamptz,
  email_attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  constraint deadline_reminders_unique unique (participant_id, kind, stage, due_date)
);

comment on table public.deadline_reminders is 'Reminders about a participant''s decision end or plan evaluation date. Open while due_date is still the current date. Written only by run_deadline_reminders(); admin reads.';

create table public.reminder_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  created integer not null default 0,
  emailed integer not null default 0,
  failed integer not null default 0
);

comment on table public.reminder_runs is 'One row per run of the reminder job (heartbeat). Written only by record_reminder_run(); admin reads.';

-- The migration counts as the first run, so "no run for 36 h" is measured from here.
insert into public.reminder_runs (created, emailed, failed) values (0, 0, 0);

alter table public.deadline_reminders enable row level security;
alter table public.reminder_runs enable row level security;

revoke all on public.deadline_reminders from anon, authenticated;
revoke all on public.reminder_runs from anon, authenticated;
grant select on public.deadline_reminders to authenticated;
grant select on public.reminder_runs to authenticated;

create policy deadline_reminders_select_admin on public.deadline_reminders
  for select to authenticated
  using ((select public.is_admin()));

create policy reminder_runs_select_admin on public.reminder_runs
  for select to authenticated
  using ((select public.is_admin()));

create view public.open_deadline_reminders
with (security_invoker = true)
as
select
  r.id,
  r.participant_id,
  p.first_name,
  p.last_name,
  r.kind,
  r.stage,
  r.due_date,
  r.emailed_at,
  r.email_attempts,
  r.last_error,
  r.created_at
from public.deadline_reminders r
join public.participants p on p.id = r.participant_id and p.archived_at is null
join public.participant_deadlines d on d.participant_id = r.participant_id
where not r.skipped
  and r.due_date = case r.kind
    when 'decision' then d.decision_end
    else d.plan_evaluation_due
  end;

revoke all on public.open_deadline_reminders from anon, authenticated;
grant select on public.open_deadline_reminders to authenticated;

-- Creates the reminders that are due on p_today and returns how many it created.
create function public.run_deadline_reminders(
  p_today date default (now() at time zone 'Europe/Warsaw')::date
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item record;
  month_on date;
  week_on date;
  added integer;
  created integer := 0;
begin
  for item in
    select p.id as participant_id, k.kind, k.due
    from public.participants p
    join public.participant_deadlines d on d.participant_id = p.id
    cross join lateral (
      values
        ('decision'::public.reminder_kind, d.decision_end),
        ('plan_evaluation'::public.reminder_kind, d.plan_evaluation_due)
    ) as k (kind, due)
    where p.archived_at is null and k.due is not null
  loop
    month_on := (item.due - interval '1 month')::date;
    week_on := item.due - 7;

    if p_today >= week_on then
      insert into public.deadline_reminders (participant_id, kind, stage, due_date)
      values (item.participant_id, item.kind, 'week', item.due)
      on conflict do nothing;
      get diagnostics added = row_count;
      created := created + added;

      -- A month stage never sent is recorded as skipped: the week reminder covers it.
      insert into public.deadline_reminders (participant_id, kind, stage, due_date, skipped)
      values (item.participant_id, item.kind, 'month', item.due, true)
      on conflict do nothing;
    elsif p_today >= month_on then
      insert into public.deadline_reminders (participant_id, kind, stage, due_date)
      values (item.participant_id, item.kind, 'month', item.due)
      on conflict do nothing;
      get diagnostics added = row_count;
      created := created + added;
    end if;
  end loop;

  return created;
end;
$$;

-- Open reminders whose email has not been sent, with the admin's address (null when there is none).
create function public.pending_reminder_emails()
returns table (
  reminder_id bigint,
  participant_id uuid,
  first_name text,
  last_name text,
  kind public.reminder_kind,
  stage public.reminder_stage,
  due_date date,
  admin_email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.id,
    o.participant_id,
    o.first_name,
    o.last_name,
    o.kind,
    o.stage,
    o.due_date,
    (select profile.email from public.profiles profile where profile.role = 'admin')
  from public.open_deadline_reminders o
  where o.emailed_at is null
  order by o.due_date, o.last_name, o.first_name, o.id;
$$;

-- Records the outcome of one digest: sent (p_error null) or failed (attempt counted, error kept).
create function public.record_reminder_email(p_ids bigint[], p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.deadline_reminders
  set emailed_at = case when p_error is null then now() else emailed_at end,
      email_attempts = case when p_error is null then email_attempts else email_attempts + 1 end,
      last_error = case when p_error is null then null else left(p_error, 200) end
  where id = any (p_ids);
$$;

create function public.record_reminder_run(p_created integer, p_emailed integer, p_failed integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.reminder_runs (created, emailed, failed) values (p_created, p_emailed, p_failed);
  delete from public.reminder_runs where ran_at < now() - interval '30 days';
end;
$$;

revoke execute on function public.run_deadline_reminders(date) from public, anon, authenticated;
revoke execute on function public.pending_reminder_emails() from public, anon, authenticated;
revoke execute on function public.record_reminder_email(bigint[], text) from public, anon, authenticated;
revoke execute on function public.record_reminder_run(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.run_deadline_reminders(date) to service_role;
grant execute on function public.pending_reminder_emails() to service_role;
grant execute on function public.record_reminder_email(bigint[], text) to service_role;
grant execute on function public.record_reminder_run(integer, integer, integer) to service_role;
