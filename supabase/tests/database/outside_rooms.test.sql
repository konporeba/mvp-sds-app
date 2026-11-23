-- Activities outside the facility (room kind 'outside'): the admin creates them like any room;
-- they are not workshops, so they never enter the rotation plan or a caregiver's profile;
-- participants go there through moves, and a mark tapped there is stored in the participant's own
-- workshop, never in the outside room.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'outside-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'outside-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

-- Start from a known plan (the local plan's rows are removed in this transaction), week 1.
delete from public.rotation_workshops where true;

insert into public.rooms (id, name, kind) values
  ('38000000-0000-0000-0000-000000000001', 'Outside Plastyczna', 'workshop'),
  ('38000000-0000-0000-0000-000000000002', 'Outside Basen', 'outside');

insert into public.participant_groups (id, name) values
  ('48000000-0000-0000-0000-000000000001', 'Outside I A');

insert into public.rotation_workshops (room_id, position) values ('38000000-0000-0000-0000-000000000001', 1);
insert into public.rotation_slots (week, room_id, group_id) values
  (1, '38000000-0000-0000-0000-000000000001', '48000000-0000-0000-0000-000000000001');
update public.rotation_state set current_week = 1, set_at = now();

insert into public.participants (id, first_name, last_name, group_id) values
  ('58000000-0000-0000-0000-000000000001', 'Outside', 'Grupa', '48000000-0000-0000-0000-000000000001');

-- As the admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.rooms (name, kind) values ('Outside Kino', 'outside') $$,
  'admin creates activities outside the facility'
);

select throws_ok(
  $$ insert into public.rotation_workshops (room_id, position) values ('38000000-0000-0000-0000-000000000002', 2) $$,
  '23514', 'rotation_room_not_workshop', 'an outside room cannot be a column of the rotation plan'
);

select throws_ok(
  $$ update public.rooms set kind = 'outside' where id = '38000000-0000-0000-0000-000000000001' $$,
  '23514', 'room_kind_in_rotation', 'a workshop in the plan cannot become an outside room'
);

select throws_ok(
  $$ update public.profiles set workshop_room_id = '38000000-0000-0000-0000-000000000002'
     where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '23514', 'profile_room_not_workshop', 'a caregiver cannot be assigned an outside room as their workshop'
);

-- As the caregiver.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select throws_ok(
  $$ insert into public.rooms (name, kind) values ('Outside Teatr', 'outside') $$,
  '42501', null, 'caregiver cannot create an outside room'
);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('58000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000002') $$,
  'caregiver moves a participant to activities outside the facility'
);

select throws_ok(
  $$ select public.set_attendance('58000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000002', 'present') $$,
  '23514', 'attendance_room_not_current', 'a mark cannot be stored in the outside room'
);

select public.set_attendance('58000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', 'absent', 'other');

select is(
  (select room_id::text from public.attendance_marks where participant_id = '58000000-0000-0000-0000-000000000001'),
  '38000000-0000-0000-0000-000000000001',
  'a mark tapped outside is stored in the participant''s own workshop'
);

select is(
  (select absence_reason::text from public.attendance_marks where participant_id = '58000000-0000-0000-0000-000000000001'),
  'other',
  'with its absence type'
);

select * from finish();
rollback;
