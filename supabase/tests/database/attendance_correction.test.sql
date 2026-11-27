-- Late attendance correction: admin_set_attendance() (admin only, weekdays from the 1st of the
-- previous Warsaw month to today, not before the participant was added, stores that day's
-- workshop, beats older queued taps, "only unmarked" for the bulk action), its list form
-- admin_set_attendance_many(), the readers attendance_day() and attendance_month_days(), and
-- rotation_week_on(), which current_rotation_week() is now built on.
-- Run with: npx supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(42);

-- Setup (as postgres). Demote any real local admin; the transaction rolls back.
update public.profiles set role = 'caregiver' where role = 'admin';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'correction-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'correction-caregiver@example.com');

update public.profiles set role = 'admin', first_name = 'Natalia', last_name = 'Testowa'
where id = '00000000-0000-0000-0000-00000000000a';

-- A known two-week plan (the local plan's rows go in this transaction) and no marks.
delete from public.attendance_marks where true;
delete from public.rotation_workshops where true;
alter table public.rotation_weeks disable trigger rotation_weeks_check;
delete from public.rotation_weeks where number > 2;
insert into public.rotation_weeks (number) values (1), (2) on conflict do nothing;
alter table public.rotation_weeks enable trigger rotation_weeks_check;

insert into public.rooms (id, name, kind) values
  ('38000000-0000-0000-0000-00000000000a', 'Correction A', 'workshop'),
  ('38000000-0000-0000-0000-00000000000b', 'Correction B', 'workshop');

insert into public.participant_groups (id, name) values
  ('48000000-0000-0000-0000-000000000001', 'Correction G'),
  ('48000000-0000-0000-0000-000000000002', 'Correction K');

-- G: week 1 in A, week 2 in B. K: only week 2, in A.
insert into public.rotation_workshops (room_id, position) values
  ('38000000-0000-0000-0000-00000000000a', 1),
  ('38000000-0000-0000-0000-00000000000b', 2);
insert into public.rotation_slots (week, room_id, group_id) values
  (1, '38000000-0000-0000-0000-00000000000a', '48000000-0000-0000-0000-000000000001'),
  (2, '38000000-0000-0000-0000-00000000000b', '48000000-0000-0000-0000-000000000001'),
  (2, '38000000-0000-0000-0000-00000000000a', '48000000-0000-0000-0000-000000000002');

-- This week is week 2, so last week was week 1. Moving the anchor alone does not re-anchor.
update public.rotation_state
set anchor_week = 2, anchor_monday = public.week_monday(public.facility_today())
where id;

insert into public.participants (id, first_name, last_name, group_id, archived_at) values
  ('58000000-0000-0000-0000-000000000001', 'Correction', 'Jeden', '48000000-0000-0000-0000-000000000001', null),
  ('58000000-0000-0000-0000-000000000002', 'Correction', 'Dwa', '48000000-0000-0000-0000-000000000001', null),
  ('58000000-0000-0000-0000-000000000003', 'Correction', 'Bez grupy', null, null),
  ('58000000-0000-0000-0000-000000000004', 'Correction', 'Archiwum', '48000000-0000-0000-0000-000000000001', now()),
  ('58000000-0000-0000-0000-000000000005', 'Correction', 'Pięć', '48000000-0000-0000-0000-000000000002', null),
  ('58000000-0000-0000-0000-000000000006', 'Correction', 'Archiwum bez', '48000000-0000-0000-0000-000000000001', now());

-- Everyone above joined months ago; Nowy was added today, so no earlier day is theirs.
update public.participants set created_at = now() - interval '4 months'
where id::text like '58000000-%';
insert into public.participants (id, first_name, last_name, group_id) values
  ('58000000-0000-0000-0000-000000000007', 'Correction', 'Nowy', '48000000-0000-0000-0000-000000000001');

-- The days the tests use, relative to today (Warsaw).
create temp table d as
select
  t.today,
  public.week_monday(t.today) - 7 as last_mon,
  public.week_monday(t.today) - 2 as last_sat,
  public.week_monday(t.today) - 1 as last_sun,
  -- The latest weekday before today: within the 3 days a queued tap may reach back.
  t.today - case extract(isodow from t.today)::int when 1 then 3 when 7 then 2 else 1 end as recent,
  ws + case extract(isodow from ws)::int when 6 then 2 when 7 then 1 else 0 end as first_open,
  (ws - 1) - case extract(isodow from ws - 1)::int when 7 then 2 when 6 then 1 else 0 end as last_closed
from (select public.facility_today() as today, public.attendance_correction_window_start() as ws) t;
grant select on d to authenticated, anon;

-- An archived participant's mark from last Monday (written directly: the trigger refuses archived).
alter table public.attendance_marks disable trigger attendance_marks_check;
insert into public.attendance_marks (participant_id, day, status, absence_reason, room_id)
select '58000000-0000-0000-0000-000000000004', last_mon, 'absent', 'sick', '38000000-0000-0000-0000-00000000000a' from d;
alter table public.attendance_marks enable trigger attendance_marks_check;

-- rotation_week_on
select is((select public.rotation_week_on(last_mon) from d), 1::smallint, 'last week is week 1');
select is((select public.rotation_week_on(last_mon - 7) from d), 2::smallint, 'two weeks back wraps to week 2 (before the anchor)');
select is((select public.rotation_week_on(today + 7) from d), 1::smallint, 'next week wraps to week 1');
select is(public.current_rotation_week(), 2::smallint, 'current_rotation_week() is rotation_week_on(today)');

-- As the caregiver.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);

select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', (select last_mon from d), 'present') $$,
  '42501', null, 'a caregiver cannot correct attendance'
);
select throws_ok(
  $$ select * from public.admin_set_attendance_many((select last_mon from d),
       '[{"participantId":"58000000-0000-0000-0000-000000000001","status":"present"}]') $$,
  '42501', null, 'a caregiver cannot correct a list of marks'
);
select throws_ok(
  $$ select * from public.attendance_day((select last_mon from d)) $$,
  '42501', null, 'a caregiver cannot read the correction list'
);
select throws_ok(
  $$ select * from public.attendance_month_days((select today from d)) $$,
  '42501', null, 'a caregiver cannot read the month''s days'
);

-- As the admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', last_mon, 'present', 'sick') from d;

select is(
  (select m.room_id from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.last_mon),
  '38000000-0000-0000-0000-00000000000a'::uuid,
  'a correction stores the group''s workshop in that day''s week, not this week''s'
);
select is(
  (select m.status::text || '/' || coalesce(m.absence_reason::text, 'none') from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.last_mon),
  'present/none',
  'a present correction stores no absence type'
);
select ok(
  (select m.marked_by = '00000000-0000-0000-0000-00000000000a' and m.marked_at = now()
   from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.last_mon),
  'a correction is marked by the admin, now'
);

select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', first_open, 'absent', 'excused') from d;

select is(
  (select m.status::text || '/' || m.absence_reason::text from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.first_open),
  'absent/excused',
  'the first weekday of the previous month can be corrected, with the absence type'
);

select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', (select last_closed from d), 'present') $$,
  '23514', 'attendance_day_outside_window', 'a day before the previous month cannot be corrected'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', (select today + 1 from d), 'present') $$,
  '23514', 'attendance_day_outside_window', 'a future day cannot be corrected'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', (select last_sat from d), 'present') $$,
  '23514', 'attendance_day_weekend', 'a Saturday cannot be corrected'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', (select last_sun from d), 'present') $$,
  '23514', 'attendance_day_weekend', 'a Sunday cannot be corrected'
);

-- Today can be corrected too, in this week's workshop (the trigger's check for today).
select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', today, 'present')
from d where extract(isodow from today) < 6;

select case
  when extract(isodow from public.facility_today()) < 6 then is(
    (select m.room_id from public.attendance_marks m
     where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = public.facility_today()),
    '38000000-0000-0000-0000-00000000000b'::uuid,
    'today''s correction is stored in this week''s workshop'
  )
  else skip('today is a weekend', 1)
end;

select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000003', (select last_mon from d), 'present') $$,
  '23514', 'attendance_no_workshop', 'a participant without a group cannot be marked'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000004', (select recent from d), 'present') $$,
  '23514', 'attendance_participant_archived', 'an archived participant cannot be marked'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-0000000000ff', (select last_mon from d), 'present') $$,
  '23503', null, 'an unknown participant is refused'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000004', (select last_mon from d), null) $$,
  '23514', 'attendance_participant_archived', 'an archived participant''s mark cannot be cleared'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-0000000000ff', (select last_mon from d), null) $$,
  '23503', null, 'clearing an unknown participant is refused'
);
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000007', (select last_mon from d), 'present') $$,
  '23514', 'attendance_before_joining', 'a day before the participant was added cannot be marked'
);

-- "Only unmarked" leaves an existing mark as it is.
select throws_ok(
  $$ select public.admin_set_attendance('58000000-0000-0000-0000-000000000001', (select last_mon from d), 'absent', 'sick', true) $$,
  '23514', 'attendance_already_marked', 'only-unmarked refuses a day that already has a mark'
);
select is(
  (select m.status::text from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.last_mon),
  'present',
  'the refused only-unmarked write left the mark unchanged'
);

-- K has no cell last week: its cell this week is used.
select public.admin_set_attendance('58000000-0000-0000-0000-000000000005', last_mon, 'present') from d;

select is(
  (select m.room_id from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000005' and m.day = d.last_mon),
  '38000000-0000-0000-0000-00000000000a'::uuid,
  'without a cell that week, the group''s cell this week is used'
);

-- A queued tap from that day, delivered after the correction, does not replace it.
select public.admin_set_attendance('58000000-0000-0000-0000-000000000002', recent, 'absent', 'sick') from d;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select public.set_attendance_at(
  '58000000-0000-0000-0000-000000000002',
  '38000000-0000-0000-0000-00000000000a',
  'present',
  (recent + time '10:00') at time zone 'Europe/Warsaw'
) from d;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(
  (select m.status::text || '/' || m.absence_reason::text from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000002' and m.day = d.recent),
  'absent/sick',
  'an older queued tap delivered later does not replace the correction'
);

select public.admin_set_attendance('58000000-0000-0000-0000-000000000002', recent, null) from d;

select is(
  (select count(*)::integer from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000002' and m.day = d.recent),
  0,
  'a correction with no status clears the mark'
);

select public.admin_set_attendance('58000000-0000-0000-0000-000000000002', recent, 'present', null, true) from d;

select is(
  (select m.status::text from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000002' and m.day = d.recent),
  'present',
  'only-unmarked fills in a missing mark'
);

-- admin_set_attendance_many: each mark answered in order; a refused one leaves the others saved.
select results_eq(
  $$ select participant_id, error_code, error_message
     from public.admin_set_attendance_many((select recent from d), '[
       {"participantId":"58000000-0000-0000-0000-000000000001","status":"absent","absenceReason":"sick"},
       {"participantId":"58000000-0000-0000-0000-000000000003","status":"present"},
       {"participantId":"58000000-0000-0000-0000-000000000007","status":"present"}
     ]') $$,
  $$ values
       ('58000000-0000-0000-0000-000000000001', null::text, null::text),
       ('58000000-0000-0000-0000-000000000003', '23514', 'attendance_no_workshop'),
       ('58000000-0000-0000-0000-000000000007', '23514', 'attendance_before_joining') $$,
  'a list of marks is answered mark by mark, in order'
);
select is(
  (select m.status::text || '/' || m.absence_reason::text from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.recent),
  'absent/sick',
  'the saved mark of the list is stored'
);
select results_eq(
  $$ select participant_id, error_message
     from public.admin_set_attendance_many((select recent from d), '[
       {"participantId":"58000000-0000-0000-0000-000000000001","status":"present"},
       {"participantId":"58000000-0000-0000-0000-000000000005","status":"present"}
     ]', true) $$,
  $$ values
       ('58000000-0000-0000-0000-000000000001', 'attendance_already_marked'),
       ('58000000-0000-0000-0000-000000000005', null::text) $$,
  'only-unmarked in a list skips who is already marked and marks the rest'
);
select is(
  (select m.status::text from public.attendance_marks m, d
   where m.participant_id = '58000000-0000-0000-0000-000000000001' and m.day = d.recent),
  'absent',
  'the skipped mark stays as it was'
);

-- attendance_day
select set_eq(
  $$ select participant_id from public.attendance_day((select last_mon from d))
     where participant_id::text like '58000000-%' $$,
  $$ values
       ('58000000-0000-0000-0000-000000000001'::uuid),
       ('58000000-0000-0000-0000-000000000002'::uuid),
       ('58000000-0000-0000-0000-000000000003'::uuid),
       ('58000000-0000-0000-0000-000000000004'::uuid),
       ('58000000-0000-0000-0000-000000000005'::uuid) $$,
  'the day lists active participants added by then and archived ones marked that day'
);
select results_eq(
  $$ select status::text, marked_by_first_name, marked_by_last_name, room_name, group_name
     from public.attendance_day((select last_mon from d))
     where participant_id = '58000000-0000-0000-0000-000000000001' $$,
  $$ values ('present', 'Natalia', 'Testowa', 'Correction A', 'Correction G') $$,
  'a marked row carries its status, who marked it, the room and the group'
);
select results_eq(
  $$ select participant_id, archived, status::text, room_id
     from public.attendance_day((select last_mon from d))
     where participant_id in (
       '58000000-0000-0000-0000-000000000002',
       '58000000-0000-0000-0000-000000000003',
       '58000000-0000-0000-0000-000000000004')
     order by participant_id $$,
  $$ values
       ('58000000-0000-0000-0000-000000000002'::uuid, false, null::text, '38000000-0000-0000-0000-00000000000a'::uuid),
       ('58000000-0000-0000-0000-000000000003'::uuid, false, null::text, null::uuid),
       ('58000000-0000-0000-0000-000000000004'::uuid, true, 'absent', '38000000-0000-0000-0000-00000000000a'::uuid) $$,
  'unmarked rows get that day''s workshop (none without a group); archived rows are flagged'
);

-- attendance_month_days
select results_eq(
  $$ select present, absent, unmarked, editable
     from public.attendance_month_days((select last_mon from d))
     where day = (select last_mon from d) $$,
  $$ values (2, 1, 1, true) $$,
  'a day counts marks by status and the participants who could be marked but are not'
);
select results_eq(
  $$ select editable from public.attendance_month_days((select first_open from d))
     where day = (select first_open from d) $$,
  $$ values (true) $$,
  'the first weekday of the previous month is editable'
);
select results_eq(
  $$ select editable from public.attendance_month_days((select last_closed from d))
     where day = (select last_closed from d) $$,
  $$ values (false) $$,
  'a day before the previous month is not editable'
);
select ok(
  (select coalesce(bool_and(extract(isodow from m.day) < 6 and m.day <= d.today), true)
   from public.attendance_month_days((select today from d)) m, d)
  and (select count(*) from public.attendance_month_days((select today from d))) = (
    select count(*) from d, generate_series(date_trunc('month', d.today), d.today, interval '1 day') g
    where extract(isodow from g) < 6
  ),
  'the month lists every weekday up to today and nothing else'
);

reset role;

select ok(
  not has_function_privilege('anon', 'public.admin_set_attendance(uuid, date, public.attendance_status, public.absence_reason, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.admin_set_attendance_many(date, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.attendance_day(date)', 'execute')
  and not has_function_privilege('anon', 'public.attendance_month_days(date)', 'execute')
  and not has_function_privilege('anon', 'public.rotation_week_on(date)', 'execute')
  and not has_function_privilege('anon', 'public.workshop_on(uuid, date)', 'execute'),
  'anon cannot call the correction functions'
);
select ok(
  has_function_privilege('authenticated', 'public.admin_set_attendance(uuid, date, public.attendance_status, public.absence_reason, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_set_attendance_many(date, jsonb, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.attendance_day(date)', 'execute')
  and has_function_privilege('authenticated', 'public.attendance_month_days(date)', 'execute'),
  'signed-in users can call them (the functions check the admin themselves)'
);

select * from finish();
rollback;
