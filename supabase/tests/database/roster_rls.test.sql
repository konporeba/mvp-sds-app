-- RLS and integrity rules for rooms, participants and participant_deadlines:
-- caregivers read active rooms and participants but no dates and write nothing;
-- the admin reads and writes everything; the database keeps homes valid (home_room_id is
-- deprecated by the group rotation, so a home no longer blocks archiving its room).
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(42);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'roster-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'roster-caregiver@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

insert into public.rooms (id, name, kind, archived_at) values
  ('10000000-0000-0000-0000-000000000001', 'Roster Plastyczna', 'workshop', null),
  ('10000000-0000-0000-0000-000000000002', 'Roster Stolarska', 'workshop', null),
  ('10000000-0000-0000-0000-000000000003', 'Roster Psycholog', 'specialist', null),
  ('10000000-0000-0000-0000-000000000004', 'Roster Ogrodnicza', 'workshop', now());

-- p1 active (home Plastyczna), p2 archived (home Stolarska), p3 active without a home.
insert into public.participants (id, first_name, last_name, home_room_id, archived_at) values
  ('20000000-0000-0000-0000-000000000001', 'Anna', 'Kowalczyk', '10000000-0000-0000-0000-000000000001', null),
  ('20000000-0000-0000-0000-000000000002', 'Jan', 'Nowak', '10000000-0000-0000-0000-000000000002', now()),
  ('20000000-0000-0000-0000-000000000003', 'Maria', 'Sobczak', null, null);

insert into public.participant_deadlines (participant_id, decision_kind, decision_start, decision_end, plan_evaluation_due) values
  ('20000000-0000-0000-0000-000000000001', 'one_year', '2026-01-01', '2027-01-01', '2026-12-01');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.rooms'::regclass),
  'RLS is enabled on rooms'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.participants'::regclass),
  'RLS is enabled on participants'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.participant_deadlines'::regclass),
  'RLS is enabled on participant_deadlines'
);

-- As the caregiver.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select is(
  (select array_agg(name order by name) from public.rooms where name like 'Roster %'),
  array['Roster Plastyczna', 'Roster Psycholog', 'Roster Stolarska'],
  'caregiver sees active rooms only'
);

select is(
  (select array_agg(first_name order by first_name) from public.participants where id::text like '20000000-%'),
  array['Anna', 'Maria'],
  'caregiver sees active participants only'
);

select is_empty(
  $$ select 1 from public.participant_deadlines $$,
  'caregiver sees no deadlines'
);

select throws_ok(
  $$ insert into public.rooms (name, kind) values ('Roster Nowa', 'workshop') $$,
  '42501',
  null,
  'caregiver cannot insert rooms'
);

select is_empty(
  $$ update public.rooms set name = 'Roster Zmieniona' where id = '10000000-0000-0000-0000-000000000001' returning id $$,
  'caregiver cannot update rooms'
);

select is_empty(
  $$ delete from public.rooms where id = '10000000-0000-0000-0000-000000000003' returning id $$,
  'caregiver cannot delete rooms'
);

select throws_ok(
  $$ insert into public.participants (first_name, last_name) values ('Roster', 'Nowy') $$,
  '42501',
  null,
  'caregiver cannot insert participants'
);

select is_empty(
  $$ update public.participants set last_name = 'Zmieniony' where id = '20000000-0000-0000-0000-000000000001' returning id $$,
  'caregiver cannot update participants'
);

select is_empty(
  $$ delete from public.participants where id = '20000000-0000-0000-0000-000000000003' returning id $$,
  'caregiver cannot delete participants'
);

select throws_ok(
  $$ insert into public.participant_deadlines (participant_id) values ('20000000-0000-0000-0000-000000000003') $$,
  '42501',
  null,
  'caregiver cannot insert deadlines'
);

select is_empty(
  $$ update public.participant_deadlines set decision_end = '2030-01-01' returning participant_id $$,
  'caregiver cannot update deadlines'
);

select throws_ok(
  $$ select public.save_participant(null, 'Roster', 'Nowy', null, null, null, null, null) $$,
  '42501',
  null,
  'caregiver cannot save participants'
);

select throws_ok($$ truncate public.rooms cascade $$, '42501', null, 'caregiver cannot truncate rooms');
select throws_ok($$ truncate public.participants cascade $$, '42501', null, 'caregiver cannot truncate participants');
select throws_ok($$ truncate public.participant_deadlines $$, '42501', null, 'caregiver cannot truncate deadlines');

-- As anon.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select throws_ok($$ select * from public.rooms $$, '42501', null, 'anon cannot read rooms');
select throws_ok($$ select * from public.participants $$, '42501', null, 'anon cannot read participants');
select throws_ok($$ select * from public.participant_deadlines $$, '42501', null, 'anon cannot read deadlines');

select throws_ok(
  $$ select public.save_participant(null, 'Roster', 'Nowy', null, null, null, null, null) $$,
  '42501',
  null,
  'anon cannot call save_participant'
);

-- Back as postgres: the caregiver's writes changed nothing.
reset role;

select is(
  (select name from public.rooms where id = '10000000-0000-0000-0000-000000000001'),
  'Roster Plastyczna',
  'room is unchanged after the caregiver update'
);

-- As the admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(
  (select count(*) from public.rooms where name like 'Roster %'),
  4::bigint,
  'admin sees archived rooms too'
);

select is(
  (select count(*) from public.participants where id::text like '20000000-%'),
  3::bigint,
  'admin sees archived participants too'
);

select is(
  (select decision_end from public.participant_deadlines where participant_id = '20000000-0000-0000-0000-000000000001'),
  '2027-01-01'::date,
  'admin reads deadlines'
);

do $$
begin
  perform set_config(
    'test.new_id',
    public.save_participant(null, 'Roster', 'Nowy', '10000000-0000-0000-0000-000000000001', 'three_months', '2026-10-01', '2027-01-01', '2027-03-01')::text,
    true
  );
end;
$$;

select is(
  (select decision_kind::text from public.participant_deadlines where participant_id = current_setting('test.new_id')::uuid),
  'three_months',
  'save_participant creates a participant with its deadlines'
);

do $$
begin
  perform public.save_participant(
    current_setting('test.new_id')::uuid, 'Roster', 'Zmieniony', null, null, null, null, '2027-04-01'
  );
end;
$$;

select is(
  (select array[p.last_name, coalesce(d.decision_kind::text, 'none'), d.plan_evaluation_due::text]
   from public.participants p join public.participant_deadlines d on d.participant_id = p.id
   where p.id = current_setting('test.new_id')::uuid),
  array['Zmieniony', 'none', '2027-04-01'],
  'save_participant updates the participant and clears the decision'
);

select throws_ok(
  $$ insert into public.rooms (name, kind) values ('roster plastyczna', 'workshop') $$,
  '23505',
  null,
  'a room name that differs only in case is rejected'
);

select throws_ok(
  $$ update public.participants set home_room_id = '10000000-0000-0000-0000-000000000003' where id = '20000000-0000-0000-0000-000000000003' $$,
  '23514',
  'home_room_not_workshop',
  'a specialist room cannot be a home'
);

select throws_ok(
  $$ update public.participants set home_room_id = '10000000-0000-0000-0000-000000000004' where id = '20000000-0000-0000-0000-000000000003' $$,
  '23514',
  'home_room_archived',
  'an archived workshop cannot be an active participant''s home'
);

-- The home workshop is deprecated by the group rotation (S-03): it no longer blocks rooms.
select lives_ok(
  $$ update public.rooms set archived_at = now() where id = '10000000-0000-0000-0000-000000000001' $$,
  'a workshop that is only an active participant''s home can be archived'
);

update public.rooms set archived_at = null where id = '10000000-0000-0000-0000-000000000001';

select lives_ok(
  $$ update public.rooms set kind = 'specialist' where id = '10000000-0000-0000-0000-000000000001' $$,
  'a workshop that is only an active participant''s home can become a specialist room'
);

update public.rooms set kind = 'workshop' where id = '10000000-0000-0000-0000-000000000001';

select lives_ok(
  $$ update public.rooms set archived_at = now() where id = '10000000-0000-0000-0000-000000000002' $$,
  'a workshop that is home only to archived participants can be archived'
);

select lives_ok(
  $$ update public.participants set archived_at = null where id = '20000000-0000-0000-0000-000000000002' $$,
  'a participant whose unchanged (deprecated) home workshop is archived can be restored'
);

update public.participants set archived_at = now() where id = '20000000-0000-0000-0000-000000000002';

select throws_ok(
  $$ delete from public.rooms where id = '10000000-0000-0000-0000-000000000002' $$,
  '23503',
  null,
  'a room referenced by a participant cannot be deleted'
);

select throws_ok(
  $$ select public.save_participant(null, 'Roster', 'Błędny', null, 'one_year', '2026-05-01', '2026-05-01', null) $$,
  '23514',
  null,
  'a decision that does not end after it starts is rejected'
);

select is(
  (select count(*) from public.participants where last_name = 'Błędny'),
  0::bigint,
  'a rejected save leaves no participant behind'
);

select throws_ok(
  $$ select public.save_participant(null, 'Roster', 'Częściowy', null, null, '2026-05-01', '2027-05-01', null) $$,
  '23514',
  null,
  'a partly filled decision is rejected'
);

select lives_ok(
  $$ update public.rooms set archived_at = null where id = '10000000-0000-0000-0000-000000000004' $$,
  'admin can restore an archived room'
);

select lives_ok(
  $$ delete from public.rooms where id = '10000000-0000-0000-0000-000000000003' $$,
  'admin can delete a room nothing references'
);

delete from public.participants where id = '20000000-0000-0000-0000-000000000001';

select is_empty(
  $$ select 1 from public.participant_deadlines where participant_id = '20000000-0000-0000-0000-000000000001' $$,
  'deleting a participant removes its deadlines'
);

select * from finish();
rollback;
