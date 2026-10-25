-- Rules of the deadline reminders: which stage is due when, late and past dates, renewal,
-- archived people, idempotency, and that only the admin sees them and only service_role runs
-- the job functions.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(44);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a7', 'reminders-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c7', 'reminders-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a7';

insert into public.participants (id, first_name, last_name, archived_at) values
  ('57000000-0000-0000-0000-000000000001', 'Rem', 'Pierwszy', null),
  ('57000000-0000-0000-0000-000000000002', 'Rem', 'Spozniony', null),
  ('57000000-0000-0000-0000-000000000003', 'Rem', 'Tydzien', null),
  ('57000000-0000-0000-0000-000000000004', 'Rem', 'Przeszly', null),
  ('57000000-0000-0000-0000-000000000005', 'Rem', 'Archiwum', now()),
  ('57000000-0000-0000-0000-000000000006', 'Rem', 'Bezdat', null),
  ('57000000-0000-0000-0000-000000000007', 'Rem', 'Marzec', null);

select ok((select relrowsecurity from pg_class where oid = 'public.deadline_reminders'::regclass), 'RLS is enabled on deadline_reminders');
select ok((select relrowsecurity from pg_class where oid = 'public.reminder_runs'::regclass), 'RLS is enabled on reminder_runs');

-- Part A: one decision ending 2026-10-21 (month stage from 2026-09-21, week stage from 2026-10-14).
insert into public.participant_deadlines (participant_id, decision_kind, decision_start, decision_end)
values ('57000000-0000-0000-0000-000000000001', 'three_months', '2026-07-21', '2026-10-21');

select is(public.run_deadline_reminders('2026-09-20'), 0, 'nothing is due the day before the month stage');
select is(public.run_deadline_reminders('2026-09-21'), 1, 'the month stage is created on its day');
select is(
  (select array[kind::text, stage::text, skipped::text] from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000001'),
  array['decision', 'month', 'false'],
  'it is a decision month reminder, not skipped'
);
select is(public.run_deadline_reminders('2026-09-21'), 0, 'running again the same day creates nothing');
select is(public.run_deadline_reminders('2026-10-13'), 0, 'nothing new the day before the week stage');
select is(public.run_deadline_reminders('2026-10-14'), 1, 'the week stage is created on its day');
select is(
  (select count(*) from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000001' and not skipped),
  2::bigint,
  'both stages exist for the date'
);
select is(
  (select count(*) from public.open_deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000001'),
  2::bigint,
  'both stages are open while the date stands'
);

-- Part B: a late date, a date under a week away, a past date, an archived person, no dates, a month-end date.
insert into public.participant_deadlines (participant_id, decision_kind, decision_start, decision_end, plan_evaluation_due) values
  ('57000000-0000-0000-0000-000000000002', 'three_months', '2026-07-21', '2026-10-21', null),
  ('57000000-0000-0000-0000-000000000003', 'three_months', '2026-07-04', '2026-10-04', null),
  ('57000000-0000-0000-0000-000000000004', null, null, null, '2026-09-28'),
  ('57000000-0000-0000-0000-000000000005', 'three_months', '2026-07-04', '2026-10-04', null),
  ('57000000-0000-0000-0000-000000000006', null, null, null, null),
  ('57000000-0000-0000-0000-000000000007', null, null, null, '2027-03-31');

select lives_ok($$ select public.run_deadline_reminders('2026-10-01') $$, 'a run with several situations succeeds');

select is(
  (select array_agg(stage::text || ':' || skipped::text order by stage) from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000002'),
  array['month:false'],
  'a date 20 days away gets the month stage at once'
);
select is(
  (select array_agg(stage::text || ':' || skipped::text order by stage) from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000003'),
  array['month:true', 'week:false'],
  'a date 3 days away gets the week stage and the month stage is recorded as skipped'
);
select is(
  (select count(*) from public.open_deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000003'),
  1::bigint,
  'a skipped stage is not open'
);
select is(
  (select array_agg(kind::text || ':' || stage::text order by stage) from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000004' and not skipped),
  array['plan_evaluation:week'],
  'a plan evaluation date already past gets the week stage'
);
select is(
  (select count(*) from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000005'),
  0::bigint,
  'an archived participant gets no reminder'
);
select is(
  (select count(*) from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000006'),
  0::bigint,
  'a participant without dates gets no reminder'
);

-- Calendar month: 31 March minus one month is 28 February.
select lives_ok($$ select public.run_deadline_reminders('2027-02-27') $$, 'a run on 27 February succeeds');
select is(
  (select count(*) from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000007'),
  0::bigint,
  'a 31 March date has no reminder on 27 February'
);
select lives_ok($$ select public.run_deadline_reminders('2027-02-28') $$, 'a run on 28 February succeeds');
select is(
  (select array_agg(stage::text || ':' || due_date::text) from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000007'),
  array['month:2027-03-31'],
  'a 31 March date gets the month stage on 28 February'
);

-- Part C: renewal. A new decision end closes the old reminders and restarts the stages.
update public.participant_deadlines set decision_end = '2027-06-30', decision_start = '2027-03-30'
where participant_id = '57000000-0000-0000-0000-000000000001';

select is(
  (select count(*) from public.open_deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000001'),
  0::bigint,
  'changing the date closes the old reminders'
);
select is(
  (select count(*) from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000001'),
  2::bigint,
  'the old reminders stay as history'
);
select lives_ok($$ select public.run_deadline_reminders('2027-05-30') $$, 'a run after the renewal succeeds');
select is(
  (select array_agg(stage::text || ':' || due_date::text) from public.open_deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000001'),
  array['month:2027-06-30'],
  'the stages restart from the new date'
);

-- Reverting to the earlier date reopens its old reminders as they were (already emailed or not) and
-- creates nothing new for it; moving on again closes them. A known behaviour, not a bug.
update public.participant_deadlines set decision_end = '2026-10-21', decision_start = '2026-07-21'
where participant_id = '57000000-0000-0000-0000-000000000001';
select lives_ok($$ select public.run_deadline_reminders('2027-05-30') $$, 'a run after reverting the date succeeds');
select is(
  (select array_agg(stage::text || ':' || due_date::text order by stage) from public.open_deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000001'),
  array['month:2026-10-21', 'week:2026-10-21'],
  'reverting the date reopens the old reminders and a run adds none'
);
update public.participant_deadlines set decision_end = '2027-06-30', decision_start = '2027-03-30'
where participant_id = '57000000-0000-0000-0000-000000000001';

-- Archiving closes the open reminders.
update public.participants set archived_at = now() where id = '57000000-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.open_deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000001'),
  0::bigint,
  'archiving a participant closes their reminders'
);
update public.participants set archived_at = null where id = '57000000-0000-0000-0000-000000000001';

-- Email bookkeeping.
select is(
  (select distinct admin_email from public.pending_reminder_emails()),
  'reminders-admin@example.com',
  'pending emails carry the admin''s address'
);
select ok(
  (select count(*) from public.pending_reminder_emails() where participant_id = '57000000-0000-0000-0000-000000000003') = 1,
  'an open unsent reminder is pending'
);

select lives_ok(
  $$ select public.record_reminder_email(
       array(select id from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000003' and not skipped),
       'Resend 500') $$,
  'a failed send is recorded'
);
select is(
  (select array[email_attempts::text, last_error, (emailed_at is null)::text] from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000003' and not skipped),
  array['1', 'Resend 500', 'true'],
  'a failure counts an attempt, keeps the error and leaves the email unsent'
);
select lives_ok(
  $$ select public.record_reminder_email(
       array(select id from public.deadline_reminders where participant_id = '57000000-0000-0000-0000-000000000003' and not skipped),
       null) $$,
  'a successful send is recorded'
);
select is(
  (select array[email_attempts::text, last_error, (emailed_at is not null)::text] from public.deadline_reminders
    where participant_id = '57000000-0000-0000-0000-000000000003' and not skipped),
  array['1', null, 'true'],
  'a success sets the time and clears the error'
);
select is(
  (select count(*) from public.pending_reminder_emails() where participant_id = '57000000-0000-0000-0000-000000000003'),
  0::bigint,
  'a sent reminder is no longer pending'
);
select lives_ok($$ select public.record_reminder_run(3, 2, 1) $$, 'a run is recorded');
select is((select count(*) from public.reminder_runs where created = 3 and emailed = 2 and failed = 1), 1::bigint, 'the run row holds the counts');

-- Access: the admin reads, a caregiver sees nothing, nobody but service_role runs the job.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a7","role":"authenticated"}', true);
select ok((select count(*) from public.open_deadline_reminders) > 0, 'the admin sees the open reminders');
select throws_ok($$ select public.run_deadline_reminders('2026-10-01') $$, '42501', null, 'the admin cannot run the job function');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c7","role":"authenticated"}', true);
select is((select count(*) from public.deadline_reminders), 0::bigint, 'a caregiver sees no reminders');
select is((select count(*) from public.open_deadline_reminders), 0::bigint, 'a caregiver sees no open reminders');
select throws_ok($$ select * from public.pending_reminder_emails() $$, '42501', null, 'a caregiver cannot read the pending emails');
select throws_ok($$ truncate public.deadline_reminders $$, '42501', null, 'truncating deadline_reminders is refused');
select throws_ok($$ truncate public.reminder_runs $$, '42501', null, 'truncating reminder_runs is refused');

select * from finish();
rollback;
