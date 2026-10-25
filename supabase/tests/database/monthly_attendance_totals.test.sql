-- monthly_attendance_totals(): present and absent days per participant for one calendar
-- month; month boundaries; archived participants only with marks; admin only.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'totals-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'totals-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

insert into public.rooms (id, name, kind) values
  ('32000000-0000-0000-0000-000000000001', 'Totals Plastyczna', 'workshop');

insert into public.participant_groups (id, name) values
  ('42000000-0000-0000-0000-000000000001', 'Tot I A');

-- Marks are inserted for fixed past days; the room/week trigger is about live writes only.
alter table public.attendance_marks disable trigger attendance_marks_check;

insert into public.participants (id, first_name, last_name, group_id, archived_at) values
  ('52000000-0000-0000-0000-000000000001', 'Tot', 'Obecny', '42000000-0000-0000-0000-000000000001', null),
  ('52000000-0000-0000-0000-000000000002', 'Tot', 'Zero', null, null),
  ('52000000-0000-0000-0000-000000000003', 'Tot', 'Archiwum z oznaczeniem', '42000000-0000-0000-0000-000000000001', now()),
  ('52000000-0000-0000-0000-000000000004', 'Tot', 'Archiwum bez oznaczenia', null, now()),
  ('52000000-0000-0000-0000-000000000005', 'Tot', 'Spóźniony', '42000000-0000-0000-0000-000000000001', null);

-- The live-write trigger is back for the late-tap case below; the room is in the group's plan.
insert into public.rotation_workshops (room_id, position)
  select '32000000-0000-0000-0000-000000000001', coalesce(max(position), 0) + 1 from public.rotation_workshops;
insert into public.rotation_slots (week, room_id, group_id)
  values (1, '32000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000001')
  on conflict do nothing;

insert into public.attendance_marks (participant_id, day, status, room_id) values
  -- Obecny, March 2027: 1st and 31st present (boundaries), two more present, one absent.
  ('52000000-0000-0000-0000-000000000001', '2027-03-01', 'present', '32000000-0000-0000-0000-000000000001'),
  ('52000000-0000-0000-0000-000000000001', '2027-03-10', 'present', '32000000-0000-0000-0000-000000000001'),
  ('52000000-0000-0000-0000-000000000001', '2027-03-11', 'absent', '32000000-0000-0000-0000-000000000001'),
  ('52000000-0000-0000-0000-000000000001', '2027-03-15', 'present', '32000000-0000-0000-0000-000000000001'),
  ('52000000-0000-0000-0000-000000000001', '2027-03-31', 'present', '32000000-0000-0000-0000-000000000001'),
  -- Neighbouring months must not leak into March.
  ('52000000-0000-0000-0000-000000000001', '2027-02-28', 'present', '32000000-0000-0000-0000-000000000001'),
  ('52000000-0000-0000-0000-000000000001', '2027-04-01', 'present', '32000000-0000-0000-0000-000000000001'),
  -- Archived participant with one mark in March only.
  ('52000000-0000-0000-0000-000000000003', '2027-03-05', 'present', '32000000-0000-0000-0000-000000000001');

alter table public.attendance_marks enable trigger attendance_marks_check;

-- As the admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select results_eq(
  $$ select present_days, absent_days from public.monthly_attendance_totals('2027-03-17')
     where participant_id = '52000000-0000-0000-0000-000000000001' $$,
  $$ values (4, 1) $$,
  'present and absent days are counted separately; first and last day of the month are in'
);

select results_eq(
  $$ select present_days, absent_days from public.monthly_attendance_totals('2027-02-01')
     where participant_id = '52000000-0000-0000-0000-000000000001' $$,
  $$ values (1, 0) $$,
  'February counts only its own day (28th)'
);

select results_eq(
  $$ select present_days, absent_days from public.monthly_attendance_totals('2027-04-30')
     where participant_id = '52000000-0000-0000-0000-000000000001' $$,
  $$ values (1, 0) $$,
  'April counts only its own day (1st); any date inside the month selects it'
);

select results_eq(
  $$ select present_days, absent_days from public.monthly_attendance_totals('2027-03-01')
     where participant_id = '52000000-0000-0000-0000-000000000002' $$,
  $$ values (0, 0) $$,
  'an active participant without marks appears with zeros'
);

select is(
  (select group_name from public.monthly_attendance_totals('2027-03-01')
   where participant_id = '52000000-0000-0000-0000-000000000001'),
  'Tot I A',
  'the row carries the participant''s group'
);

select is(
  (select group_name from public.monthly_attendance_totals('2027-03-01')
   where participant_id = '52000000-0000-0000-0000-000000000002'),
  null,
  'a participant without a group is listed with no group'
);

select is(
  (select count(*)::int from public.monthly_attendance_totals('2027-03-01')
   where participant_id = '52000000-0000-0000-0000-000000000003'),
  1,
  'an archived participant with a mark that month is listed'
);

select is(
  (select count(*)::int from public.monthly_attendance_totals('2027-04-01')
   where participant_id = '52000000-0000-0000-0000-000000000003'),
  0,
  'an archived participant without a mark that month is not listed'
);

select is(
  (select count(*)::int from public.monthly_attendance_totals('2027-03-01')
   where participant_id = '52000000-0000-0000-0000-000000000004'),
  0,
  'an archived participant who never has marks is not listed'
);

select is(
  (select count(*)::int from public.monthly_attendance_totals('2027-03-01')
   where participant_id = '52000000-0000-0000-0000-000000000001'),
  1,
  'each participant appears once'
);

-- A tap queued offline two days ago counts on the day it was tapped (its month), not today.
select public.set_attendance_at(
  '52000000-0000-0000-0000-000000000005',
  '32000000-0000-0000-0000-000000000001',
  'present',
  now() - interval '2 days'
);
select is(
  (select present_days from public.monthly_attendance_totals(public.facility_today() - 2)
   where participant_id = '52000000-0000-0000-0000-000000000005'),
  1,
  'a late-synced mark counts in the month of the day it was tapped'
);

-- As the caregiver.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok(
  $$ select * from public.monthly_attendance_totals('2027-03-01') $$,
  '42501',
  'only the admin may read attendance totals',
  'a caregiver cannot read the totals'
);

-- As anon.
set local role anon;
select throws_ok(
  $$ select * from public.monthly_attendance_totals('2027-03-01') $$,
  '42501',
  null,
  'anon cannot execute the function'
);

reset role;
select ok(
  has_function_privilege('authenticated', 'public.monthly_attendance_totals(date)', 'execute')
    and not has_function_privilege('anon', 'public.monthly_attendance_totals(date)', 'execute'),
  'execute is granted to authenticated only'
);
select ok(
  (select prosecdef = false from pg_proc where oid = 'public.monthly_attendance_totals(date)'::regprocedure),
  'the function runs with the caller''s rights (RLS applies)'
);

select * from finish();
rollback;
