-- RLS on public.profiles: caregivers see only themselves and cannot write;
-- the admin sees everyone and edits names and workshop only; only one admin may
-- exist; a caregiver's workshop stays an active workshop.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'rls-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'rls-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'rls-caregiver-2@example.com');

insert into public.rooms (id, name, kind, archived_at) values
  ('10000000-0000-0000-0000-0000000000a1', 'Accounts Plastyczna', 'workshop', null),
  ('10000000-0000-0000-0000-0000000000a2', 'Accounts Psycholog', 'specialist', null),
  ('10000000-0000-0000-0000-0000000000a3', 'Accounts Ogrodnicza', 'workshop', now());

select ok(
  (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass),
  'RLS is enabled on profiles'
);

select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'caregiver',
  'new auth user gets a caregiver profile'
);

select is(
  (select email from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'rls-caregiver-1@example.com',
  'new auth user''s profile carries their email'
);

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000c2' $$,
  '23505',
  null,
  'a second admin is rejected'
);

-- As caregiver 1.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select is(
  (select array_agg(id) from public.profiles),
  array['00000000-0000-0000-0000-0000000000c1'::uuid],
  'caregiver sees only their own profile'
);

select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '42501',
  null,
  'caregiver cannot promote themselves'
);

select throws_ok(
  $$ insert into public.profiles (id) values ('00000000-0000-0000-0000-0000000000c9') $$,
  '42501',
  null,
  'caregiver cannot insert profiles'
);

select throws_ok(
  $$ delete from public.profiles where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '42501',
  null,
  'caregiver cannot delete profiles'
);

select throws_ok(
  $$ truncate public.profiles $$,
  '42501',
  null,
  'caregiver cannot truncate profiles'
);

select is(public.is_admin(), false, 'is_admin() is false for a caregiver');

-- Granted column, but no policy for caregivers: the update matches no rows.
update public.profiles set first_name = 'Ewa' where id = '00000000-0000-0000-0000-0000000000c1';

select is(
  (select first_name from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  null,
  'caregiver cannot change their own name'
);

select throws_ok(
  $$ update public.profiles set email = 'other@example.com' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '42501',
  null,
  'caregiver cannot change their email'
);

update public.profiles set workshop_room_id = '10000000-0000-0000-0000-0000000000a1'
  where id = '00000000-0000-0000-0000-0000000000c1';

select is(
  (select workshop_room_id from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  null,
  'caregiver cannot choose their own workshop'
);

-- Invisible to caregiver 1, so checked as the admin below.
update public.profiles set first_name = 'Obca' where id = '00000000-0000-0000-0000-0000000000c2';

-- As the admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(public.is_admin(), true, 'is_admin() is true for the admin');

select is(
  (select first_name from public.profiles where id = '00000000-0000-0000-0000-0000000000c2'),
  null,
  'caregiver cannot change another caregiver''s name'
);

select is(
  (select count(*) from public.profiles where id in (
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-0000000000c1',
    '00000000-0000-0000-0000-0000000000c2'
  )),
  3::bigint,
  'admin sees every profile'
);

select lives_ok(
  $$ update public.profiles
     set first_name = 'Ewa', last_name = 'Lis', workshop_room_id = '10000000-0000-0000-0000-0000000000a1'
     where id = '00000000-0000-0000-0000-0000000000c1' $$,
  'admin sets a caregiver''s name and workshop'
);

select is(
  (select array[first_name, last_name, workshop_room_id::text] from public.profiles
   where id = '00000000-0000-0000-0000-0000000000c1'),
  array['Ewa', 'Lis', '10000000-0000-0000-0000-0000000000a1'],
  'the caregiver''s name and workshop are saved'
);

select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000c2' $$,
  '42501',
  null,
  'admin cannot change roles through the API'
);

select throws_ok(
  $$ update public.profiles set email = 'other@example.com' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '42501',
  null,
  'admin cannot change emails through the API'
);

select throws_ok(
  $$ update public.profiles set first_name = ' Ewa' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '23514',
  null,
  'names must be trimmed'
);

select throws_ok(
  $$ update public.profiles set workshop_room_id = '10000000-0000-0000-0000-0000000000a2'
     where id = '00000000-0000-0000-0000-0000000000c2' $$,
  '23514',
  'profile_room_not_workshop',
  'a specialist room cannot be a caregiver''s workshop'
);

select throws_ok(
  $$ update public.profiles set workshop_room_id = '10000000-0000-0000-0000-0000000000a3'
     where id = '00000000-0000-0000-0000-0000000000c2' $$,
  '23514',
  'profile_room_archived',
  'an archived workshop cannot be assigned'
);

select throws_ok(
  $$ update public.rooms set kind = 'specialist' where id = '10000000-0000-0000-0000-0000000000a1' $$,
  '23514',
  'room_kind_assigned',
  'an assigned workshop cannot become a specialist room'
);

select throws_ok(
  $$ delete from public.rooms where id = '10000000-0000-0000-0000-0000000000a1' $$,
  '23503',
  null,
  'an assigned workshop cannot be deleted'
);

-- As caregiver 1 again: they read their own workshop.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select is(
  (select r.name from public.profiles p join public.rooms r on r.id = p.workshop_room_id
   where p.id = '00000000-0000-0000-0000-0000000000c1'),
  'Accounts Plastyczna',
  'caregiver reads their own workshop'
);

-- As the admin: archiving the workshop unassigns its caregivers.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select lives_ok(
  $$ update public.rooms set archived_at = now() where id = '10000000-0000-0000-0000-0000000000a1' $$,
  'admin archives an assigned workshop'
);

select is(
  (select workshop_room_id from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  null,
  'archiving a workshop unassigns its caregivers'
);

select lives_ok(
  $$ update public.rooms set kind = 'specialist' where id = '10000000-0000-0000-0000-0000000000a1' $$,
  'an unassigned archived workshop can change kind'
);

-- As anon.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select throws_ok(
  $$ select * from public.profiles $$,
  '42501',
  null,
  'anon cannot read profiles'
);

-- Back as postgres: the failed self-promotion left the role unchanged.
reset role;

select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'caregiver',
  'caregiver role is unchanged after the rejected update'
);

select is(
  (select email from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'rls-caregiver-1@example.com',
  'caregiver email is unchanged after the rejected updates'
);

select ok(
  not has_table_privilege('authenticated', 'public.profiles', 'insert, delete, truncate'),
  'authenticated has no insert, delete or truncate on profiles'
);

select * from finish();
rollback;
