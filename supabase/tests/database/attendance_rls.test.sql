-- RLS and integrity rules for attendance marks: any staff member marks and clears today's
-- attendance in the participant's current rotation workshop; nothing else can be written;
-- everyone reads; marks keep their participant and room (restrict) and outlive the account.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'attendance-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'attendance-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'attendance-caregiver-2@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

-- Weeks 1–6 are seeded; start from a known plan (the local plan's rows are removed in this
-- transaction) and set the current week to 1.
delete from public.rotation_workshops where true;

insert into public.rooms (id, name, kind) values
  ('31000000-0000-0000-0000-000000000001', 'Attendance Plastyczna', 'workshop'),
  ('31000000-0000-0000-0000-000000000002', 'Attendance Kulinarna', 'workshop'),
  ('31000000-0000-0000-0000-000000000003', 'Attendance Poza planem', 'workshop');

insert into public.participant_groups (id, name) values
  ('41000000-0000-0000-0000-000000000001', 'Att I A');

insert into public.rotation_workshops (room_id, position) values
  ('31000000-0000-0000-0000-000000000001', 1),
  ('31000000-0000-0000-0000-000000000002', 2);
insert into public.rotation_slots (week, room_id, group_id) values
  (1, '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001'),
  (2, '31000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000001');
update public.rotation_state set current_week = 1, set_at = now();

insert into public.participants (id, first_name, last_name, group_id, archived_at) values
  ('51000000-0000-0000-0000-000000000001', 'Att', 'Grupa', '41000000-0000-0000-0000-000000000001', null),
  ('51000000-0000-0000-0000-000000000002', 'Att', 'Bez grupy', null, null),
  ('51000000-0000-0000-0000-000000000003', 'Att', 'Archiwum', '41000000-0000-0000-0000-000000000001', now()),
  ('51000000-0000-0000-0000-000000000004', 'Att', 'Spóźniony', '41000000-0000-0000-0000-000000000001', null);

select ok((select relrowsecurity from pg_class where oid = 'public.attendance_marks'::regclass), 'RLS is enabled on attendance_marks');

-- As caregiver 1.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select isnt(
  public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'present'),
  null::timestamptz,
  'caregiver marks a participant present in their current workshop'
);

select is(
  (select array[status::text, room_id::text, marked_by::text, day::text] from public.attendance_marks
    where participant_id = '51000000-0000-0000-0000-000000000001'),
  array['present', '31000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', public.facility_today()::text],
  'the mark holds status, room, who marked it and today''s date'
);

select public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'absent');

select is(
  (select array[count(*)::text, min(status::text)] from public.attendance_marks
    where participant_id = '51000000-0000-0000-0000-000000000001'),
  array['1', 'absent'],
  'marking again changes the same row to absent'
);

select is(
  public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', null),
  null::timestamptz,
  'a null status clears the mark'
);

select is(
  (select count(*) from public.attendance_marks where participant_id = '51000000-0000-0000-0000-000000000001'),
  0::bigint,
  'the cleared mark is gone'
);

select throws_ok(
  $$ select public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000002', 'present') $$,
  '23514', 'attendance_room_not_current', 'a room other than the group''s current workshop is refused'
);

select throws_ok(
  $$ select public.set_attendance('51000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'present') $$,
  '23514', 'attendance_room_not_current', 'a participant without a group is refused'
);

select throws_ok(
  $$ select public.set_attendance('51000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000001', 'present') $$,
  '23514', 'attendance_participant_archived', 'an archived participant is refused'
);

select throws_ok(
  format($$ insert into public.attendance_marks (participant_id, day, status, room_id)
    values ('51000000-0000-0000-0000-000000000001', %L, 'present', '31000000-0000-0000-0000-000000000001') $$,
    public.facility_today() - 5),
  '42501', null, 'a direct insert for 5 days ago is refused'
);

select throws_ok(
  $$ insert into public.attendance_marks (participant_id, status, room_id, marked_by)
    values ('51000000-0000-0000-0000-000000000001', 'present', '31000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-0000000000c2') $$,
  '42501', null, 'a direct insert marked by another user is refused'
);

-- As the admin: marks like a caregiver.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select isnt(
  public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'present'),
  null::timestamptz,
  'the admin marks a participant present'
);

-- Caregiver 2 overwrites: the last write wins.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);

select public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'absent');

select is(
  (select array[status::text, marked_by::text] from public.attendance_marks
    where participant_id = '51000000-0000-0000-0000-000000000001'),
  array['absent', '00000000-0000-0000-0000-0000000000c2'],
  'a second user overwrites the mark and becomes marked_by'
);

select is((select count(*) from public.attendance_marks), 1::bigint, 'caregivers read all marks');

-- Marks change only through the two functions: a direct write could skip the newer-wins rule.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select throws_ok(
  $$ update public.attendance_marks set marked_at = now() + interval '1 day'
    where participant_id = '51000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'a direct update (such as a future marked_at) is refused'
);

select throws_ok(
  $$ delete from public.attendance_marks where participant_id = '51000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'a direct delete is refused'
);

select throws_ok($$ truncate public.attendance_marks $$, '42501', null, 'caregiver cannot truncate attendance_marks');

-- The functions run as their owner, so they check the caller themselves.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);

select throws_ok(
  $$ select public.set_attendance_at('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'present', now()) $$,
  '42501', 'staff_only', 'a caller without a user id cannot mark'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

-- Queued taps: set_attendance_at records a mark for the day it was tapped; the later tap wins.
select is(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'present', now() - interval '2 hours'),
  now() - interval '2 hours',
  'a queued mark is stamped with its tap time'
);

select is(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'absent', now() - interval '3 hours'),
  now() - interval '2 hours',
  'an older tap does not replace a newer mark and returns the stored time'
);

select is(
  (select status::text from public.attendance_marks where participant_id = '51000000-0000-0000-0000-000000000004'),
  'present',
  'the newer mark is kept'
);

select is(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'absent', now() - interval '1 hour'),
  now() - interval '1 hour',
  'a newer tap replaces the mark'
);

select is(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', null, now() - interval '2 hours'),
  now() - interval '1 hour',
  'an older clear does not delete a newer mark'
);

select is(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', null, now()),
  null::timestamptz,
  'a newer clear deletes the mark'
);

select is(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'present', now() + interval '1 hour'),
  now(),
  'a tap time later than the server clock is set to the server clock'
);

select isnt(
  public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000002', 'present', now() - interval '2 days'),
  null::timestamptz,
  'a mark tapped 2 days ago is accepted in a workshop the group has in another week'
);

select is(
  (select day from public.attendance_marks
    where participant_id = '51000000-0000-0000-0000-000000000004' and room_id = '31000000-0000-0000-0000-000000000002'),
  public.facility_today() - 2,
  'a late mark is recorded for the day it was tapped'
);

select throws_ok(
  $$ select public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000003', 'present', now() - interval '2 days') $$,
  '23514', 'attendance_room_not_current', 'a late mark in a room outside the group''s plan is refused'
);

select throws_ok(
  $$ select public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000002', 'present', now()) $$,
  '23514', 'attendance_room_not_current', 'today''s mark still needs the current week''s workshop'
);

select throws_ok(
  $$ select public.set_attendance_at('51000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'present', now() - interval '5 days') $$,
  '23514', 'attendance_too_old', 'a tap older than 3 days is refused'
);

select throws_ok(
  $$ select public.set_attendance_at('51000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000001', 'present', now()) $$,
  '23514', 'attendance_participant_archived', 'a queued mark for an archived participant is refused'
);

-- No current week: nobody has a workshop.
reset role;
update public.rotation_state set current_week = null;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select throws_ok(
  $$ select public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'present') $$,
  '23514', 'attendance_room_not_current', 'with no current week every mark is refused'
);

-- As anon.
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.attendance_marks $$, '42501', null, 'anon cannot read attendance_marks');
select throws_ok(
  $$ select public.set_attendance('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'present') $$,
  '42501', null, 'anon cannot call set_attendance'
);
select throws_ok(
  $$ select public.set_attendance_at('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'present', now()) $$,
  '42501', null, 'anon cannot call set_attendance_at'
);

-- Marks keep their participant and room.
reset role;
select throws_ok(
  $$ delete from public.participants where id = '51000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'a participant with marks cannot be deleted'
);

-- A deleted account leaves its marks, without a name.
delete from auth.users where id = '00000000-0000-0000-0000-0000000000c2';

select is(
  (select marked_by from public.attendance_marks
    where participant_id = '51000000-0000-0000-0000-000000000001' and day = public.facility_today()),
  null::uuid,
  'deleting the account that marked sets marked_by to null and keeps the mark'
);

select * from finish();
rollback;
