-- RLS and integrity rules for participant moves: any staff member logs a move or a return for
-- today, as themselves; nothing can be changed or removed afterwards; everyone reads; moves
-- keep their participant and room (restrict) and outlive the account.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'moves-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'moves-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'moves-caregiver-2@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

insert into public.rooms (id, name, kind, archived_at) values
  ('32000000-0000-0000-0000-000000000001', 'Moves Plastyczna', 'workshop', null),
  ('32000000-0000-0000-0000-000000000002', 'Moves Psycholog', 'specialist', null),
  ('32000000-0000-0000-0000-000000000003', 'Moves Archiwalny', 'specialist', now());

insert into public.participants (id, first_name, last_name, group_id, archived_at) values
  ('52000000-0000-0000-0000-000000000001', 'Move', 'Pierwszy', null, null),
  ('52000000-0000-0000-0000-000000000002', 'Move', 'Archiwum', null, now()),
  ('52000000-0000-0000-0000-000000000003', 'Move', 'Spóźniony', null, null);

select ok((select relrowsecurity from pg_class where oid = 'public.participant_moves'::regclass), 'RLS is enabled on participant_moves');

select is(
  (select count(*) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename in ('participant_moves', 'attendance_marks')),
  2::bigint,
  'participant_moves and attendance_marks are in the Realtime publication'
);

-- As caregiver 1.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000002') $$,
  'a caregiver moves a participant to a specialist room'
);

select is(
  (select array[room_id::text, moved_by::text, day::text] from public.participant_moves
    where participant_id = '52000000-0000-0000-0000-000000000001'),
  array['32000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000c1', public.facility_today()::text],
  'the move holds the room, who moved and today''s date'
);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000001') $$,
  'a caregiver moves a participant to another workshop'
);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', null) $$,
  'a return (null room) is logged'
);

select is(
  (select array_agg(room_id::text order by id) from public.participant_moves
    where participant_id = '52000000-0000-0000-0000-000000000001'),
  array['32000000-0000-0000-0000-000000000002', '32000000-0000-0000-0000-000000000001', null],
  'every move is kept as its own row; the highest id is the newest'
);

select throws_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000002', '32000000-0000-0000-0000-000000000002') $$,
  '23514', 'move_participant_archived', 'an archived participant is refused'
);

select throws_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000003') $$,
  '23514', 'move_room_archived', 'an archived room is refused'
);

select lives_ok(
  format($$ insert into public.participant_moves (participant_id, room_id, day)
    values ('52000000-0000-0000-0000-000000000003', '32000000-0000-0000-0000-000000000002', %L) $$,
    public.facility_today() - 1),
  'an insert that names another day is accepted'
);

select is(
  (select day from public.participant_moves where participant_id = '52000000-0000-0000-0000-000000000003'),
  public.facility_today(),
  'the day follows the tap time, not the day the caller names'
);

select throws_ok(
  $$ insert into public.participant_moves (participant_id, room_id, moved_by)
     values ('52000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000002',
             '00000000-0000-0000-0000-0000000000c2') $$,
  '42501', null, 'an insert moved by another user is refused'
);

select throws_ok(
  $$ update public.participant_moves set room_id = null $$,
  '42501', null, 'a move cannot be updated'
);

select throws_ok(
  $$ delete from public.participant_moves $$,
  '42501', null, 'a move cannot be deleted'
);

select throws_ok($$ truncate public.participant_moves $$, '42501', null, 'caregiver cannot truncate participant_moves');

-- As the admin: moves like a caregiver.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000002') $$,
  'the admin moves a participant'
);

-- Caregiver 2 reads everything and moves again: both rows stay, the newest wins.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);

select is((select count(*) from public.participant_moves), 5::bigint, 'caregivers read all moves');

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', null) $$,
  'a second caregiver logs a return'
);

select is(
  (select moved_by::text from public.participant_moves
    where participant_id = '52000000-0000-0000-0000-000000000001' order by id desc limit 1),
  '00000000-0000-0000-0000-0000000000c2',
  'the newest move belongs to the last writer and the earlier rows are kept'
);

-- A queued move arrives late: it is recorded for the day it was tapped.
select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id, tapped_at)
     values ('52000000-0000-0000-0000-000000000003', '32000000-0000-0000-0000-000000000002', now() - interval '1 day') $$,
  'a move tapped yesterday is accepted'
);

select is(
  (select day from public.participant_moves
    where participant_id = '52000000-0000-0000-0000-000000000003' and tapped_at = now() - interval '1 day'),
  public.facility_today() - 1,
  'a late move is recorded for the day it was tapped'
);

select throws_ok(
  $$ insert into public.participant_moves (participant_id, room_id, tapped_at)
     values ('52000000-0000-0000-0000-000000000003', '32000000-0000-0000-0000-000000000002', now() - interval '5 days') $$,
  '23514', 'move_too_old', 'a move tapped more than 3 days ago is refused'
);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id, tapped_at)
     values ('52000000-0000-0000-0000-000000000003', null, now() + interval '1 hour') $$,
  'a tap time in the future is accepted'
);

select is(
  (select max(tapped_at) from public.participant_moves where participant_id = '52000000-0000-0000-0000-000000000003'),
  now(),
  'a tap time later than the server clock is set to the server clock'
);

insert into public.participant_moves (participant_id, room_id, tapped_at, moved_at)
values ('52000000-0000-0000-0000-000000000003', null, now() - interval '2 hours', now() + interval '1 day');

select is(
  (select moved_at from public.participant_moves
    where participant_id = '52000000-0000-0000-0000-000000000003' and tapped_at = now() - interval '2 hours'),
  now(),
  'moved_at is the server''s time, whatever the caller sends'
);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id, client_id)
     values ('52000000-0000-0000-0000-000000000001', null, '62000000-0000-0000-0000-000000000001')
     on conflict (client_id) do nothing $$,
  'a move with a client id is inserted'
);

select lives_ok(
  $$ insert into public.participant_moves (participant_id, room_id, client_id)
     values ('52000000-0000-0000-0000-000000000001', null, '62000000-0000-0000-0000-000000000001')
     on conflict (client_id) do nothing $$,
  'the same move retried is ignored'
);

select is(
  (select count(*) from public.participant_moves where client_id = '62000000-0000-0000-0000-000000000001'),
  1::bigint,
  'a retried move is stored once'
);

-- As anon.
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.participant_moves $$, '42501', null, 'anon cannot read participant_moves');
select throws_ok(
  $$ insert into public.participant_moves (participant_id, room_id)
     values ('52000000-0000-0000-0000-000000000001', null) $$,
  '42501', null, 'anon cannot insert a move'
);

-- Moves keep their participant and room.
reset role;
select throws_ok(
  $$ delete from public.participants where id = '52000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'a participant with moves cannot be deleted'
);
select throws_ok(
  $$ delete from public.rooms where id = '32000000-0000-0000-0000-000000000002' $$,
  '23503', null, 'a room with moves cannot be deleted'
);

-- A deleted account leaves its moves, without a name.
delete from auth.users where id = '00000000-0000-0000-0000-0000000000c2';

select is(
  (select moved_by from public.participant_moves
    where participant_id = '52000000-0000-0000-0000-000000000001' order by id desc limit 1),
  null::uuid,
  'deleting the account that moved sets moved_by to null and keeps the move'
);

select * from finish();
rollback;
