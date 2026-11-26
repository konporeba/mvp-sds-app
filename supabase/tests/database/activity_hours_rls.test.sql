-- Activity hours: everyone reads, only the admin writes (also through copy_activity_hours);
-- the checks keep a slot's times, weekday and scope consistent; a room in use cannot be deleted.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

-- Setup (as postgres). Demote any real local admin and start from no hours; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';
delete from public.activity_hours where true;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000ae', 'hours-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000ce', 'hours-caregiver@example.com');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ae';

insert into public.rooms (id, name, kind) values
  ('00000000-0000-0000-0000-0000000001e1', 'Godziny Pracownia', 'workshop'),
  ('00000000-0000-0000-0000-0000000001e2', 'Godziny Sala', 'general');

select ok((select relrowsecurity from pg_class where oid = 'public.activity_hours'::regclass), 'RLS is enabled on activity_hours');

-- As the admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ae","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, room_id)
     values (1, '08:00', '09:00', 'room', '00000000-0000-0000-0000-0000000001e2') $$,
  'the admin adds hours for one room'
);
select lives_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (1, '09:00', '12:00', 'workshops', 'Zajęcia w pracowniach') $$,
  'the admin adds hours for every workshop'
);
select lives_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (1, '12:00', '12:30', 'facility', 'Obiad') $$,
  'the admin adds hours for the whole facility'
);

select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (1, '12:00', '11:00', 'facility', 'Wstecz') $$,
  '23514', null, 'an end before the start is refused'
);
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (1, '12:00', '12:00', 'facility', 'Zero') $$,
  '23514', null, 'an end equal to the start is refused'
);
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope)
     values (6, '09:00', '10:00', 'workshops') $$,
  '23514', null, 'a weekend day is refused'
);
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope) values (1, '09:00', '10:00', 'room') $$,
  '23514', null, 'a room slot without a room is refused'
);
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, room_id)
     values (1, '09:00', '10:00', 'workshops', '00000000-0000-0000-0000-0000000001e1') $$,
  '23514', null, 'an all-workshops slot naming a room is refused'
);
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope) values (1, '09:00', '10:00', 'facility') $$,
  '23514', null, 'a whole-facility slot without a name is refused'
);
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (1, '09:00', '10:00', 'facility', '  Obiad ') $$,
  '23514', null, 'an untrimmed name is refused'
);

select lives_ok(
  $$ update public.activity_hours set ends_at = '12:15' where title = 'Zajęcia w pracowniach' $$,
  'the admin changes the hours'
);
select is(
  (select ends_at from public.activity_hours where title = 'Zajęcia w pracowniach'),
  '12:15'::time,
  'the change is stored'
);

-- Copying a day replaces the target days' hours.
select lives_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (3, '10:00', '11:00', 'facility', 'Do zastąpienia') $$,
  'Wednesday has hours of its own'
);
select is(
  (select public.copy_activity_hours(1::smallint, array[2, 3, 1]::smallint[])),
  6,
  'copying Monday to Tuesday and Wednesday copies its three slots to each (Monday itself is skipped)'
);
select is(
  (select array_agg(weekday::text || ' ' || starts_at::text order by weekday, starts_at) from public.activity_hours where weekday in (2, 3)),
  array['2 08:00:00', '2 09:00:00', '2 12:00:00', '3 08:00:00', '3 09:00:00', '3 12:00:00'],
  'the target days now hold exactly Monday''s hours'
);
select throws_ok(
  $$ select public.copy_activity_hours(1::smallint, array[1]::smallint[]) $$,
  '22023', null, 'copying a day onto itself only is refused'
);
select throws_ok(
  $$ select public.copy_activity_hours(1::smallint, array[7]::smallint[]) $$,
  '22023', null, 'copying onto a weekend day is refused'
);

-- As a caregiver: reads everything, writes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ce","role":"authenticated"}', true);

select is((select count(*) from public.activity_hours), 9::bigint, 'a caregiver reads every slot');
select throws_ok(
  $$ insert into public.activity_hours (weekday, starts_at, ends_at, scope, title)
     values (4, '09:00', '10:00', 'facility', 'Opiekun') $$,
  '42501', null, 'a caregiver cannot add hours'
);
update public.activity_hours set ends_at = '13:00' where title = 'Obiad';
delete from public.activity_hours where true;
select throws_ok(
  $$ select public.copy_activity_hours(1::smallint, array[4]::smallint[]) $$,
  '42501', null, 'a caregiver cannot copy a day'
);
select throws_ok($$ truncate public.activity_hours $$, '42501', null, 'truncating activity_hours is refused');

reset role;
select is(
  (select array[count(*)::text, max(ends_at) filter (where title = 'Obiad' and weekday = 1)::text] from public.activity_hours),
  array['9', '12:30:00'],
  'the caregiver''s update and delete changed nothing'
);

set local role anon;
select throws_ok($$ select count(*) from public.activity_hours $$, '42501', null, 'anon cannot read the hours');
reset role;

select throws_ok(
  $$ delete from public.rooms where id = '00000000-0000-0000-0000-0000000001e2' $$,
  '23503', null, 'a room with hours cannot be deleted'
);

select * from finish();
rollback;
