-- Calendar events: everyone reads, only the admin writes; the trigger decides what is announced;
-- the "new" view follows each user's seen time. Triggers are skipped (session_replication_role)
-- only to backdate rows, because every statement here runs in one transaction with one now().
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(40);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a8', 'cal-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c8', 'cal-caregiver-1@example.com'),
  ('00000000-0000-0000-0000-0000000000c9', 'cal-caregiver-2@example.com');

update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a8';
update public.profiles set created_at = now() - interval '1 day';

select ok((select relrowsecurity from pg_class where oid = 'public.calendar_events'::regclass), 'RLS is enabled on calendar_events');
select ok((select relrowsecurity from pg_class where oid = 'public.calendar_seen'::regclass), 'RLS is enabled on calendar_seen');

-- As the admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a8","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.calendar_events (title, starts_on, starts_at, ends_at)
     values ('Wycieczka', public.facility_today() + 1, '09:00', '14:00') $$,
  'the admin creates an event'
);
select is(
  (select array[announce_kind, (announced_at is not null)::text, (announced_by = created_by)::text, created_by::text]
     from public.calendar_events where title = 'Wycieczka'),
  array['new', 'true', 'true', '00000000-0000-0000-0000-0000000000a8'],
  'a future event is announced by its author as new'
);
select lives_ok(
  $$ insert into public.calendar_events (title, starts_on) values ('Dzisiaj', public.facility_today()) $$,
  'an event for today is created'
);
select is(
  (select announced_at is not null from public.calendar_events where title = 'Dzisiaj'),
  true,
  'an event for today is announced'
);
select lives_ok(
  $$ insert into public.calendar_events (title, starts_on) values ('Dawne', public.facility_today() - 3) $$,
  'an event in the past is created'
);
select is(
  (select announced_at is null and announce_kind is null from public.calendar_events where title = 'Dawne'),
  true,
  'an event in the past is not announced'
);

select throws_ok(
  $$ update public.calendar_events set announced_at = null where title = 'Wycieczka' $$,
  '42501', null, 'the admin cannot write the announce columns'
);
select throws_ok(
  $$ insert into public.calendar_events (title, starts_on, starts_at, ends_at)
     values ('Zle godziny', public.facility_today() + 1, '14:00', '09:00') $$,
  '23514', null, 'an end time before the start is refused'
);
select throws_ok(
  $$ insert into public.calendar_events (title, starts_on, ends_at)
     values ('Koniec bez poczatku', public.facility_today() + 1, '09:00') $$,
  '23514', null, 'an end time without a start time is refused'
);
select throws_ok(
  $$ insert into public.calendar_events (title, starts_on) values ('   ', public.facility_today() + 1) $$,
  '23514', null, 'a blank title is refused'
);

-- Backdate the announcements so that a new announcement is distinguishable from an old one.
reset role;
set local session_replication_role = replica;
update public.calendar_events set announced_at = now() - interval '2 hours';
set local session_replication_role = origin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a8","role":"authenticated"}', true);

select lives_ok(
  $$ update public.calendar_events set title = 'Wycieczka do Krakowa', note = 'Zabierz kanapki' where title = 'Wycieczka' $$,
  'the admin edits the title and note'
);
select is(
  (select announced_at < now() and announce_kind = 'new' from public.calendar_events where title = 'Wycieczka do Krakowa'),
  true,
  'a title and note edit does not announce again'
);

select lives_ok(
  $$ update public.calendar_events set notified_at = now(), email_failed = 2 where title = 'Wycieczka do Krakowa' $$,
  'the admin records the email outcome'
);
select is(
  (select array[(notified_at is not null)::text, email_failed::text] from public.calendar_events where title = 'Wycieczka do Krakowa'),
  array['true', '2'],
  'the email bookkeeping is stored'
);
select lives_ok(
  $$ update public.calendar_events set starts_at = '10:00' where title = 'Wycieczka do Krakowa' $$,
  'the admin changes the start time'
);
select is(
  (select array[(announced_at >= now())::text, announce_kind, (notified_at is null)::text, email_failed::text]
     from public.calendar_events where title = 'Wycieczka do Krakowa'),
  array['true', 'changed', 'true', '0'],
  'a time change announces again as changed and clears the email bookkeeping'
);

select lives_ok(
  $$ update public.calendar_events set starts_on = public.facility_today() - 1 where title = 'Dzisiaj' $$,
  'the admin moves an event to a past date'
);
select is(
  (select announced_at < now() from public.calendar_events where title = 'Dzisiaj'),
  true,
  'moving an event into the past does not announce'
);
select lives_ok(
  $$ update public.calendar_events set starts_on = public.facility_today() where title = 'Dzisiaj' $$,
  'the admin moves it back to today'
);
select is(
  (select announced_at >= now() and announce_kind = 'changed' from public.calendar_events where title = 'Dzisiaj'),
  true,
  'reverting the date announces again'
);

select is(
  (select count(*) from public.new_calendar_events),
  0::bigint,
  'the author never sees their own announcements as new'
);

-- As caregiver 1.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c8","role":"authenticated"}', true);

select is((select count(*) from public.calendar_events), 3::bigint, 'a caregiver reads every event');
select throws_ok(
  $$ insert into public.calendar_events (title, starts_on) values ('Nielegalne', public.facility_today() + 1) $$,
  '42501', null, 'a caregiver cannot create an event'
);
with u as (update public.calendar_events set title = 'Zmienione' returning 1)
select is(count(*), 0::bigint, 'a caregiver cannot update an event') from u;
with d as (delete from public.calendar_events returning 1)
select is(count(*), 0::bigint, 'a caregiver cannot delete an event') from d;
select is(
  (select array_agg(title order by title) from public.new_calendar_events),
  array['Dzisiaj', 'Wycieczka do Krakowa'],
  'a caregiver sees the announced upcoming events as new'
);
select lives_ok($$ select public.mark_calendar_seen() $$, 'a caregiver marks the calendar seen');
select is((select count(*) from public.new_calendar_events), 0::bigint, 'nothing is new after opening the calendar');

-- As caregiver 2: another user's seen row is invisible and unwritable, and they still see the events as new.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c9","role":"authenticated"}', true);

select is((select count(*) from public.calendar_seen), 0::bigint, 'a user does not see another user''s seen row');
select throws_ok(
  $$ insert into public.calendar_seen (user_id, seen_at) values ('00000000-0000-0000-0000-0000000000c8', now()) $$,
  '42501', null, 'a user cannot write another user''s seen row'
);
select is((select count(*) from public.new_calendar_events), 2::bigint, 'another user who has not opened the calendar still sees both as new');

-- A newer announcement shows again after the user had seen the older ones.
reset role;
set local session_replication_role = replica;
update public.calendar_events set announced_at = now() - interval '2 hours';
update public.calendar_seen set seen_at = now() - interval '1 hour';
set local session_replication_role = origin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a8","role":"authenticated"}', true);
update public.calendar_events set starts_at = '11:00' where title = 'Wycieczka do Krakowa';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c8","role":"authenticated"}', true);
select is(
  (select array_agg(title) from public.new_calendar_events),
  array['Wycieczka do Krakowa'],
  'a changed event is new again after it had been seen'
);

-- An account created after the announcements does not start with them marked new.
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000ca', 'cal-caregiver-3@example.com');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ca","role":"authenticated"}', true);
select is((select count(*) from public.new_calendar_events), 0::bigint, 'a new account starts with nothing marked new');

-- A past event that was never announced is "new" when its date is moved to the future, not "changed".
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a8","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.calendar_events (title, starts_on) values ('Stare', public.facility_today() - 5) $$,
  'the admin enters a past event'
);
select lives_ok(
  $$ update public.calendar_events set starts_on = public.facility_today() + 5 where title = 'Stare' $$,
  'the admin moves the past event to the future'
);
select is(
  (select announce_kind from public.calendar_events where title = 'Stare'),
  'new',
  'an event never announced before is announced as new, not changed'
);

select throws_ok($$ truncate public.calendar_events $$, '42501', null, 'truncating calendar_events is refused');
select throws_ok($$ truncate public.calendar_seen $$, '42501', null, 'truncating calendar_seen is refused');

select * from finish();
rollback;
