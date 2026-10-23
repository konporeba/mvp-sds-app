-- RLS on public.profiles: caregivers see only themselves and cannot write;
-- the admin sees everyone; only one admin may exist.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'rls-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'rls-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'rls-caregiver-2@example.com');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass),
  'RLS is enabled on profiles'
);

select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'caregiver',
  'new auth user gets a caregiver profile'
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

-- As the admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(public.is_admin(), true, 'is_admin() is true for the admin');

select is(
  (select count(*) from public.profiles where id in (
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-0000000000c1',
    '00000000-0000-0000-0000-0000000000c2'
  )),
  3::bigint,
  'admin sees every profile'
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

select * from finish();
rollback;
