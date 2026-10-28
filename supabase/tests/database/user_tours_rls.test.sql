-- Guide tours: each user reads, inserts and deletes only their own rows; nobody updates or truncates.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

-- Setup (as postgres).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'tour-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'tour-caregiver-2@example.com');

insert into public.user_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000000d2', 'welcome');

select ok((select relrowsecurity from pg_class where oid = 'public.user_tours'::regclass), 'RLS is enabled on user_tours');

-- As the first caregiver.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.user_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000000d1', 'welcome') $$,
  'a user records a finished tour'
);
select lives_ok(
  $$ insert into public.user_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000000d1', 'welcome')
     on conflict do nothing $$,
  'finishing a tour again is a no-op'
);
select is((select count(*) from public.user_tours), 1::bigint, 'a user sees only their own rows');
select throws_ok(
  $$ insert into public.user_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000000d2', 'workshop') $$,
  '42501',
  null,
  'a user cannot record a tour for someone else'
);
select throws_ok(
  $$ insert into public.user_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000000d1', 'Not a key!') $$,
  '23514',
  null,
  'a tour key must be a lowercase slug'
);
select throws_ok(
  $$ update public.user_tours set completed_at = now() - interval '1 day' $$,
  '42501',
  null,
  'rows are never updated'
);
select lives_ok($$ delete from public.user_tours $$, 'a user deletes their own rows');
select is((select count(*) from public.user_tours), 0::bigint, 'the user''s rows are gone');
select throws_ok($$ truncate public.user_tours $$, '42501', null, 'truncating user_tours is refused');

reset role;
select is(
  (select count(*) from public.user_tours where user_id = '00000000-0000-0000-0000-0000000000d2'),
  1::bigint,
  'deleting your own rows leaves other users'' rows'
);

-- Anonymous: nothing.
set local role anon;
select throws_ok($$ select * from public.user_tours $$, '42501', null, 'anon cannot read user_tours');
select throws_ok(
  $$ insert into public.user_tours (user_id, tour) values ('00000000-0000-0000-0000-0000000000d1', 'welcome') $$,
  '42501',
  null,
  'anon cannot insert into user_tours'
);

reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d2';
select is(
  (select count(*) from public.user_tours where user_id = '00000000-0000-0000-0000-0000000000d2'),
  0::bigint,
  'deleting an account deletes its rows'
);

select * from finish();
rollback;
