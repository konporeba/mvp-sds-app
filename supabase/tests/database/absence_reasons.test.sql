-- Absence types (attendance_marks.absence_reason): stored only on an absent mark, replaced with
-- the mark (the later tap wins), optional for callers that do not send one (the code deployed
-- before types existed, taps queued before then), still never written directly; counted by type
-- in monthly_attendance_totals().
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'reason-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'reason-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

-- Start from a known plan (the local plan's rows are removed in this transaction), week 1.
delete from public.rotation_workshops where true;

insert into public.rooms (id, name, kind) values
  ('37000000-0000-0000-0000-000000000001', 'Reason Plastyczna', 'workshop');

insert into public.participant_groups (id, name) values
  ('47000000-0000-0000-0000-000000000001', 'Reason I A');

insert into public.rotation_workshops (room_id, position) values ('37000000-0000-0000-0000-000000000001', 1);
insert into public.rotation_slots (week, room_id, group_id) values
  (1, '37000000-0000-0000-0000-000000000001', '47000000-0000-0000-0000-000000000001');
update public.rotation_state set current_week = 1, set_at = now();

insert into public.participants (id, first_name, last_name, group_id) values
  ('57000000-0000-0000-0000-000000000001', 'Reason', 'Dziś', '47000000-0000-0000-0000-000000000001'),
  ('57000000-0000-0000-0000-000000000002', 'Reason', 'Miesiąc', '47000000-0000-0000-0000-000000000001');

select throws_ok(
  $$ insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id)
     values ('57000000-0000-0000-0000-000000000001', '2027-05-03', 'present', 'sick', '37000000-0000-0000-0000-000000000001') $$,
  '23514', null, 'a present mark cannot carry an absence type'
);

-- Past marks for the monthly totals; the room/week trigger is about live writes only.
alter table public.attendance_marks disable trigger attendance_marks_check;
insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id) values
  ('57000000-0000-0000-0000-000000000002', '2027-05-03', 'absent', 'sick', '37000000-0000-0000-0000-000000000001'),
  ('57000000-0000-0000-0000-000000000002', '2027-05-04', 'absent', 'sick', '37000000-0000-0000-0000-000000000001'),
  ('57000000-0000-0000-0000-000000000002', '2027-05-05', 'absent', 'excused', '37000000-0000-0000-0000-000000000001'),
  ('57000000-0000-0000-0000-000000000002', '2027-05-06', 'absent', null, '37000000-0000-0000-0000-000000000001'),
  ('57000000-0000-0000-0000-000000000002', '2027-05-07', 'present', null, '37000000-0000-0000-0000-000000000001');
alter table public.attendance_marks enable trigger attendance_marks_check;

-- As the caregiver.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select public.set_attendance('57000000-0000-0000-0000-000000000001', '37000000-0000-0000-0000-000000000001', 'absent', 'sick');

select is(
  (select status::text || '/' || absence_reason::text from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  'absent/sick',
  'an absence is stored with its type'
);

-- now() is the same throughout the transaction, so this tap is as late as the mark: it wins.
select public.set_attendance_at('57000000-0000-0000-0000-000000000001', '37000000-0000-0000-0000-000000000001', 'absent', now(), 'excused');

select is(
  (select absence_reason::text from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  'excused',
  'a later queued tap changes the type'
);

select public.set_attendance_at('57000000-0000-0000-0000-000000000001', '37000000-0000-0000-0000-000000000001', 'absent', now() - interval '1 hour', 'other');

select is(
  (select absence_reason::text from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  'excused',
  'an older queued tap does not replace the type'
);

select public.set_attendance('57000000-0000-0000-0000-000000000001', '37000000-0000-0000-0000-000000000001', 'present', 'sick');

select is(
  (select status::text || '/' || coalesce(absence_reason::text, 'none') from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  'present/none',
  'a present mark stores no type, even when one is passed'
);

-- The deployed code calls the functions without a type.
select public.set_attendance('57000000-0000-0000-0000-000000000001', '37000000-0000-0000-0000-000000000001', 'absent');

select is(
  (select status::text || '/' || coalesce(absence_reason::text, 'none') from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  'absent/none',
  'an absence without a type is still saved (callers from before types existed)'
);

select public.set_attendance_at('57000000-0000-0000-0000-000000000001', '37000000-0000-0000-0000-000000000001', 'absent', now());

select is(
  (select coalesce(absence_reason::text, 'none') from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  'none',
  'a queued absence without a type is still saved'
);

select throws_ok(
  $$ update public.attendance_marks set absence_reason = 'sick'
     where participant_id = '57000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'the type cannot be written directly'
);

select is(
  (select count(*)::integer from public.attendance_marks
   where participant_id = '57000000-0000-0000-0000-000000000001' and absence_reason = 'sick'),
  0,
  'the direct write changed nothing'
);

select throws_ok(
  $$ select * from public.monthly_attendance_totals('2027-05-01') $$,
  '42501', null, 'caregiver cannot read the totals by type'
);

-- As the admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select results_eq(
  $$ select present_days, absent_days, sick_days, excused_days, other_days
     from public.monthly_attendance_totals('2027-05-01')
     where participant_id = '57000000-0000-0000-0000-000000000002' $$,
  $$ values (1, 4, 2, 1, 0) $$,
  'monthly totals count absent days by type; an untyped absence counts in absent_days only'
);

reset role;

select ok(
  not has_function_privilege('anon', 'public.set_attendance(uuid, uuid, public.attendance_status, public.absence_reason)', 'execute')
  and not has_function_privilege('anon', 'public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz, public.absence_reason)', 'execute'),
  'anon cannot call the mark functions'
);

select ok(
  has_function_privilege('authenticated', 'public.set_attendance(uuid, uuid, public.attendance_status, public.absence_reason)', 'execute')
  and has_function_privilege('authenticated', 'public.set_attendance_at(uuid, uuid, public.attendance_status, timestamptz, public.absence_reason)', 'execute'),
  'signed-in users can call the mark functions'
);

select * from finish();
rollback;
