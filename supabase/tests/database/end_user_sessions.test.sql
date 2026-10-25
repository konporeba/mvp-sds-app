-- end_user_sessions(): only the admin may end a caregiver's sessions; the admin's own
-- sessions and unknown ids are refused; other users' sessions are untouched.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'sess-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'sess-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'sess-caregiver-2@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

insert into auth.sessions (id, user_id) values
  ('20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1'),
  ('20000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c1'),
  ('20000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2');

-- As anon.
set local role anon;
select throws_ok(
  $$ select public.end_user_sessions('00000000-0000-0000-0000-0000000000c1') $$,
  '42501',
  null,
  'anon cannot execute end_user_sessions'
);

-- As caregiver 2.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select throws_ok(
  $$ select public.end_user_sessions('00000000-0000-0000-0000-0000000000c1') $$,
  '42501',
  'only the admin may end sessions',
  'a caregiver cannot end another user''s sessions'
);

-- As the admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select throws_ok(
  $$ select public.end_user_sessions('00000000-0000-0000-0000-00000000000a') $$,
  'P0002',
  'no such caregiver',
  'the admin''s own sessions cannot be ended'
);

select throws_ok(
  $$ select public.end_user_sessions('00000000-0000-0000-0000-0000000000ff') $$,
  'P0002',
  'no such caregiver',
  'an unknown id is refused'
);

select lives_ok(
  $$ select public.end_user_sessions('00000000-0000-0000-0000-0000000000c1') $$,
  'the admin ends a caregiver''s sessions'
);

reset role;

select is(
  (select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000c1'),
  0,
  'all of the caregiver''s sessions are gone'
);
select is(
  (select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000c2'),
  1,
  'another caregiver''s session is untouched'
);
select is(
  (select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-00000000000a'),
  1,
  'the admin''s session is untouched'
);
select is(
  (select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000c1'),
  1,
  'the caregiver account itself remains'
);

select * from finish();
rollback;
