-- RLS and integrity rules for participant groups and the workshop rotation:
-- caregivers read everything and write nothing; the admin writes through tables and
-- functions; a group has one workshop per week; columns are active workshops; weeks
-- stay contiguous.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(68);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'rotation-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'rotation-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

-- Start from the seeded rotation whatever the local plan holds: weeks 1–6, no current week.
-- (The trigger only allows removing the last week, so it is paused for this reset.)
alter table public.rotation_weeks disable trigger rotation_weeks_check;
delete from public.rotation_weeks where number > 6;
insert into public.rotation_weeks (number) select generate_series(1, 6) on conflict do nothing;
alter table public.rotation_weeks enable trigger rotation_weeks_check;
update public.rotation_state set current_week = null, set_at = null;
-- …and from a known plan: one column with one cell (the local plan's are removed in this transaction).
delete from public.rotation_workshops where true;

insert into public.rooms (id, name, kind, archived_at) values
  ('30000000-0000-0000-0000-000000000001', 'Rotation Plastyczna', 'workshop', null),
  ('30000000-0000-0000-0000-000000000002', 'Rotation Kulinarna', 'workshop', null),
  ('30000000-0000-0000-0000-000000000003', 'Rotation Techniczna', 'workshop', null),
  ('30000000-0000-0000-0000-000000000004', 'Rotation Psycholog', 'specialist', null),
  ('30000000-0000-0000-0000-000000000005', 'Rotation Ogrodnicza', 'workshop', now());

insert into public.participant_groups (id, name) values
  ('40000000-0000-0000-0000-000000000001', 'Rot I A'),
  ('40000000-0000-0000-0000-000000000002', 'Rot I B');

insert into public.rotation_workshops (room_id, position) values ('30000000-0000-0000-0000-000000000001', 1);
insert into public.rotation_slots (week, room_id, group_id) values
  (1, '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001');

select ok((select relrowsecurity from pg_class where oid = 'public.participant_groups'::regclass), 'RLS is enabled on participant_groups');
select ok((select relrowsecurity from pg_class where oid = 'public.rotation_weeks'::regclass), 'RLS is enabled on rotation_weeks');
select ok((select relrowsecurity from pg_class where oid = 'public.rotation_workshops'::regclass), 'RLS is enabled on rotation_workshops');
select ok((select relrowsecurity from pg_class where oid = 'public.rotation_slots'::regclass), 'RLS is enabled on rotation_slots');
select ok((select relrowsecurity from pg_class where oid = 'public.rotation_state'::regclass), 'RLS is enabled on rotation_state');

-- As the caregiver.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select is(
  (select count(*) from public.participant_groups where name like 'Rot %'),
  2::bigint,
  'caregiver reads the groups'
);

select is(
  (select count(*) from public.rotation_weeks where number between 1 and 6),
  6::bigint,
  'caregiver reads the seeded weeks 1–6'
);

select is((select count(*) from public.rotation_state), 1::bigint, 'caregiver reads the rotation state');
select is((select count(*) from public.rotation_workshops), 1::bigint, 'caregiver reads the plan''s columns');
select is((select count(*) from public.rotation_slots), 1::bigint, 'caregiver reads the plan''s cells');

-- Granted operations without a caregiver policy match no rows.
delete from public.rotation_weeks where number = 6;
select is((select count(*) from public.rotation_weeks where number = 6), 1::bigint, 'caregiver cannot remove a week');

update public.rotation_workshops set position = 7 where room_id = '30000000-0000-0000-0000-000000000001';
select is(
  (select position from public.rotation_workshops where room_id = '30000000-0000-0000-0000-000000000001'),
  1::smallint,
  'caregiver cannot reorder a column'
);

delete from public.rotation_workshops where room_id = '30000000-0000-0000-0000-000000000001';
select is((select count(*) from public.rotation_workshops), 1::bigint, 'caregiver cannot remove a column');

delete from public.rotation_slots where week = 1;
select is((select count(*) from public.rotation_slots), 1::bigint, 'caregiver cannot remove a cell');

update public.rotation_state set current_week = 1, set_at = now() where id;
select is((select current_week from public.rotation_state), null::smallint, 'caregiver cannot update the state directly');

select throws_ok(
  $$ insert into public.participant_groups (name) values ('Rot II A') $$,
  '42501', null, 'caregiver cannot create a group'
);

update public.participant_groups set name = 'Rot Zmieniona' where id = '40000000-0000-0000-0000-000000000001';

select is(
  (select name from public.participant_groups where id = '40000000-0000-0000-0000-000000000001'),
  'Rot I A',
  'caregiver cannot rename a group'
);

delete from public.participant_groups where id = '40000000-0000-0000-0000-000000000002';

select is(
  (select count(*) from public.participant_groups where id = '40000000-0000-0000-0000-000000000002'),
  1::bigint,
  'caregiver cannot delete a group'
);

select throws_ok(
  $$ insert into public.rotation_weeks (number) values (7) $$,
  '42501', null, 'caregiver cannot add a week'
);

select throws_ok(
  $$ insert into public.rotation_workshops (room_id, position) values ('30000000-0000-0000-0000-000000000001', 1) $$,
  '42501', null, 'caregiver cannot add a column'
);

select throws_ok(
  $$ insert into public.rotation_slots (week, room_id, group_id) values (1, '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'caregiver cannot add a cell'
);

select public.set_rotation_week(1::smallint);

select is((select current_week from public.rotation_state), null::smallint, 'caregiver cannot set the week');

select throws_ok(
  $$ select public.save_rotation_grid('[{"week": 1, "room_id": "30000000-0000-0000-0000-000000000001", "group_id": "40000000-0000-0000-0000-000000000001"}]') $$,
  '42501', null, 'caregiver cannot save the grid'
);

select throws_ok(
  $$ select public.set_rotation_workshops(array['30000000-0000-0000-0000-000000000001'::uuid]) $$,
  '42501', null, 'caregiver cannot set the columns'
);

select throws_ok(
  $$ select public.save_participant_with_group(null, 'Rot', 'Opiekun', '40000000-0000-0000-0000-000000000001', null, null, null, null) $$,
  '42501', null, 'caregiver cannot save a participant'
);

select throws_ok($$ truncate public.participant_groups $$, '42501', null, 'caregiver cannot truncate participant_groups');
select throws_ok($$ truncate public.rotation_weeks $$, '42501', null, 'caregiver cannot truncate rotation_weeks');
select throws_ok($$ truncate public.rotation_workshops $$, '42501', null, 'caregiver cannot truncate rotation_workshops');
select throws_ok($$ truncate public.rotation_slots $$, '42501', null, 'caregiver cannot truncate rotation_slots');
select throws_ok($$ truncate public.rotation_state $$, '42501', null, 'caregiver cannot truncate rotation_state');

-- As anon.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select throws_ok($$ select * from public.participant_groups $$, '42501', null, 'anon cannot read participant_groups');
select throws_ok($$ select * from public.rotation_weeks $$, '42501', null, 'anon cannot read rotation_weeks');
select throws_ok($$ select * from public.rotation_workshops $$, '42501', null, 'anon cannot read rotation_workshops');
select throws_ok($$ select * from public.rotation_slots $$, '42501', null, 'anon cannot read rotation_slots');
select throws_ok($$ select * from public.rotation_state $$, '42501', null, 'anon cannot read rotation_state');

reset role;
set local role authenticated;

-- As the admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.participant_groups (id, name) values ('40000000-0000-0000-0000-000000000003', 'Rot II A') $$,
  'admin creates a group'
);

update public.participant_groups set name = 'Rot II B' where id = '40000000-0000-0000-0000-000000000003';

select is(
  (select name from public.participant_groups where id = '40000000-0000-0000-0000-000000000003'),
  'Rot II B',
  'admin renames a group'
);

select lives_ok(
  $$ select public.set_rotation_workshops(array[
       '30000000-0000-0000-0000-000000000001',
       '30000000-0000-0000-0000-000000000002',
       '30000000-0000-0000-0000-000000000003']::uuid[]) $$,
  'admin sets the columns'
);

select is(
  (select array_agg(room_id order by position) from public.rotation_workshops),
  array['30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003']::uuid[],
  'columns keep the given order'
);

select throws_ok(
  $$ insert into public.rotation_workshops (room_id, position) values ('30000000-0000-0000-0000-000000000004', 9) $$,
  '23514', 'rotation_room_not_workshop', 'a specialist room cannot be a column'
);

select throws_ok(
  $$ insert into public.rotation_workshops (room_id, position) values ('30000000-0000-0000-0000-000000000005', 9) $$,
  '23514', 'rotation_room_archived', 'an archived workshop cannot be a column'
);

select lives_ok(
  $$ select public.save_rotation_grid('[
       {"week": 1, "room_id": "30000000-0000-0000-0000-000000000001", "group_id": "40000000-0000-0000-0000-000000000001"},
       {"week": 1, "room_id": "30000000-0000-0000-0000-000000000002", "group_id": "40000000-0000-0000-0000-000000000002"}
     ]') $$,
  'admin saves the grid'
);

select throws_ok(
  $$ insert into public.rotation_slots (week, room_id, group_id) values (1, '30000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000001') $$,
  '23505', null, 'a group cannot have two workshops in one week'
);

select throws_ok(
  $$ select public.save_rotation_grid('[
       {"week": 1, "room_id": "30000000-0000-0000-0000-000000000001", "group_id": "40000000-0000-0000-0000-000000000001"},
       {"week": 1, "room_id": "30000000-0000-0000-0000-000000000002", "group_id": "40000000-0000-0000-0000-000000000001"}
     ]') $$,
  '23505', null, 'saving a grid with a group twice in one week is rejected'
);

select lives_ok(
  $$ select public.save_rotation_grid('[
       {"week": 1, "room_id": "30000000-0000-0000-0000-000000000001", "group_id": "40000000-0000-0000-0000-000000000002"},
       {"week": 1, "room_id": "30000000-0000-0000-0000-000000000002", "group_id": "40000000-0000-0000-0000-000000000001"}
     ]') $$,
  'swapping two groups within a week saves'
);

select is(
  (select group_id from public.rotation_slots where week = 1 and room_id = '30000000-0000-0000-0000-000000000001'),
  '40000000-0000-0000-0000-000000000002'::uuid,
  'the swap is stored'
);

select throws_ok(
  $$ update public.rooms set archived_at = now() where id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', 'room_archive_in_rotation', 'a workshop in the plan cannot be archived'
);

select throws_ok(
  $$ update public.rooms set kind = 'specialist' where id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', 'room_kind_in_rotation', 'a workshop in the plan cannot become a specialist room'
);

select throws_ok(
  $$ delete from public.rooms where id = '30000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'a workshop in the plan cannot be deleted'
);

select throws_ok(
  $$ insert into public.rotation_weeks (number) values (8) $$,
  '23514', 'rotation_week_not_next', 'a new week must follow the last one'
);

select throws_ok(
  $$ delete from public.rotation_weeks where number = 3 $$,
  '23514', 'rotation_week_not_last', 'only the last week can be removed'
);

select public.set_rotation_week(6::smallint);

select is((select current_week from public.rotation_state), 6::smallint, 'admin sets the current week');

select public.save_rotation_grid('[
  {"week": 1, "room_id": "30000000-0000-0000-0000-000000000001", "group_id": "40000000-0000-0000-0000-000000000002"},
  {"week": 1, "room_id": "30000000-0000-0000-0000-000000000002", "group_id": "40000000-0000-0000-0000-000000000001"},
  {"week": 6, "room_id": "30000000-0000-0000-0000-000000000003", "group_id": "40000000-0000-0000-0000-000000000001"}
]');

select lives_ok($$ delete from public.rotation_weeks where number = 6 $$, 'admin removes the last week');

select is((select count(*) from public.rotation_slots where week = 6), 0::bigint, 'removing a week removes its cells');

select is((select current_week from public.rotation_state), null::smallint, 'removing the current week clears it');

select public.set_rotation_workshops(array[
  '30000000-0000-0000-0000-000000000002',
  '30000000-0000-0000-0000-000000000003']::uuid[]);

select is(
  (select count(*) from public.rotation_slots where room_id = '30000000-0000-0000-0000-000000000001'),
  0::bigint,
  'removing a column removes its cells'
);

select throws_ok(
  $$ delete from public.participant_groups where id = '40000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'a group in the plan cannot be deleted'
);

select set_config(
  'test.participant_id',
  public.save_participant_with_group(null, 'Rot', 'Uczestnik', '40000000-0000-0000-0000-000000000002', null, null, null, null)::text,
  true
);

select is(
  (select group_id from public.participants where id = current_setting('test.participant_id')::uuid),
  '40000000-0000-0000-0000-000000000002'::uuid,
  'save_participant_with_group stores the group'
);

select throws_ok(
  $$ delete from public.participant_groups where id = '40000000-0000-0000-0000-000000000002' $$,
  '23503', null, 'a group with participants cannot be deleted'
);

update public.participants set home_room_id = '30000000-0000-0000-0000-000000000002'
  where id = current_setting('test.participant_id')::uuid;

select public.save_participant_with_group(
  current_setting('test.participant_id')::uuid, 'Rot', 'Zmieniony', '40000000-0000-0000-0000-000000000003', null, null, null, null
);

select is(
  (select array[last_name, group_id::text, home_room_id::text] from public.participants where id = current_setting('test.participant_id')::uuid),
  array['Zmieniony', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002'],
  'save_participant_with_group updates name and group and leaves home_room_id alone'
);

-- The week counts on by itself (as postgres, so the anchor can be moved into the past).
reset role;
select public.set_rotation_week(2::smallint);

select is(
  (select array[anchor_week::text, anchor_monday::text] from public.rotation_state),
  array['2', public.week_monday(public.facility_today())::text],
  'setting the week anchors it to this Monday'
);
select is(public.current_rotation_week(), 2::smallint, 'the week just set is today''s week');

update public.rotation_state set anchor_week = 2, anchor_monday = public.week_monday(public.facility_today()) - 7;
select is(public.current_rotation_week(), 3::smallint, 'a week later it is the next week');

-- Weeks 1–5 are left; week 4 two Mondays ago is week 1 today (4 → 5 → 1).
update public.rotation_state set anchor_week = 4, anchor_monday = public.week_monday(public.facility_today()) - 14;
select is(public.current_rotation_week(), 1::smallint, 'after the last week the rotation starts again at week 1');

insert into public.rotation_weeks (number) values (6);
select is(public.current_rotation_week(), 1::smallint, 'adding a week keeps today''s week');
select is(
  (select array[anchor_week::text, anchor_monday::text] from public.rotation_state),
  array['1', public.week_monday(public.facility_today())::text],
  'adding a week re-anchors today''s week to this Monday'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.current_rotation_week(), 1::smallint, 'caregiver reads today''s week');
update public.rotation_state set anchor_week = 3 where id;
select is((select anchor_week from public.rotation_state), 1::smallint, 'caregiver cannot move the anchor');

select * from finish();
rollback;
