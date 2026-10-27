-- public.update_own_name: each signed-in user sets their own name and nothing else; anon cannot.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'own-name-1@example.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'own-name-2@example.com');
update public.profiles set first_name = 'Druga', last_name = 'Osoba' where id = '00000000-0000-0000-0000-0000000000d2';

select ok(
  not has_function_privilege('anon', 'public.update_own_name(text, text)', 'execute'),
  'anon cannot call update_own_name'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', true);

select lives_ok(
  $$ select public.update_own_name('Anna', 'Kowalska') $$,
  'a caregiver sets their own name'
);

select results_eq(
  $$ select first_name, last_name from public.profiles where id = '00000000-0000-0000-0000-0000000000d1' $$,
  $$ values ('Anna'::text, 'Kowalska'::text) $$,
  'the name is saved'
);

select throws_ok(
  $$ select public.update_own_name(' ', 'Kowalska') $$,
  '23514',
  null,
  'an empty name breaks the profiles check'
);

select throws_ok(
  $$ select public.update_own_name(repeat('a', 81), 'Kowalska') $$,
  '23514',
  null,
  'a name over 80 characters breaks the profiles check'
);

-- The table itself stays admin-only for writes.
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000d1' $$,
  '42501',
  null,
  'a caregiver still cannot change their role directly'
);

reset role;

select results_eq(
  $$ select first_name, last_name from public.profiles where id = '00000000-0000-0000-0000-0000000000d2' $$,
  $$ values ('Druga'::text, 'Osoba'::text) $$,
  'other profiles are untouched'
);

select set_config('request.jwt.claims', '', true);
set local role authenticated;
select throws_ok(
  $$ select public.update_own_name('Bez', 'Sesji') $$,
  '42501',
  null,
  'without a session nothing is changed'
);

select * from finish();
rollback;
