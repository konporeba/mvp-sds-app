-- The general hall (room kind 'general'): the admin creates it like any room; it is not a
-- workshop, so it never enters the rotation plan or a caregiver's profile, and a mark tapped in
-- the hall is stored in the participant's own workshop, never in the hall.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'hall-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'hall-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

-- Weeks 1–6 are seeded; start from a known plan (the local plan's rows are removed in this
-- transaction) and set the current week to 1.
delete from public.rotation_workshops where true;

insert into public.rooms (id, name, kind) values
  ('36000000-0000-0000-0000-000000000001', 'Hall Plastyczna', 'workshop'),
  ('36000000-0000-0000-0000-000000000002', 'Hall Sala', 'general');

insert into public.participant_groups (id, name) values
  ('46000000-0000-0000-0000-000000000001', 'Hall I A');

insert into public.rotation_workshops (room_id, position) values ('36000000-0000-0000-0000-000000000001', 1);
insert into public.rotation_slots (week, room_id, group_id) values
  (1, '36000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001');
update public.rotation_state set current_week = 1, set_at = now();

insert into public.participants (id, first_name, last_name, group_id) values
  ('56000000-0000-0000-0000-000000000001', 'Hall', 'Grupa', '46000000-0000-0000-0000-000000000001');

-- As the admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.rooms (name, kind) values ('Hall Druga sala', 'general') $$,
  'admin creates a general hall'
);

select throws_ok(
  $$ insert into public.rotation_workshops (room_id, position) values ('36000000-0000-0000-0000-000000000002', 2) $$,
  '23514', 'rotation_room_not_workshop', 'a hall cannot be a column of the rotation plan'
);

select throws_ok(
  $$ update public.rooms set kind = 'general' where id = '36000000-0000-0000-0000-000000000001' $$,
  '23514', 'room_kind_in_rotation', 'a workshop in the plan cannot become a hall'
);

select throws_ok(
  $$ update public.profiles set workshop_room_id = '36000000-0000-0000-0000-000000000002'
     where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '23514', 'profile_room_not_workshop', 'a caregiver cannot be assigned a hall as their workshop'
);

-- As the caregiver.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select throws_ok(
  $$ insert into public.rooms (name, kind) values ('Hall Trzecia sala', 'general') $$,
  '42501', null, 'caregiver cannot create a hall'
);

select is(
  (select kind::text from public.rooms where id = '36000000-0000-0000-0000-000000000002'),
  'general',
  'caregiver reads the hall'
);

select throws_ok(
  $$ select public.set_attendance('56000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000002', 'present') $$,
  '23514', 'attendance_room_not_current', 'a mark cannot be stored in the hall'
);

select public.set_attendance('56000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', 'present');

select is(
  (select room_id::text from public.attendance_marks where participant_id = '56000000-0000-0000-0000-000000000001'),
  '36000000-0000-0000-0000-000000000001',
  'a mark tapped in the hall is stored in the participant''s own workshop'
);

select * from finish();
rollback;
