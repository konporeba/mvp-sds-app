-- Monthly attendance totals (S-10): per participant, the days marked present and absent in a
-- calendar month (Warsaw days, as stored in attendance_marks.day).
--
-- A day counts as attended when its mark is "present": the stored room is the participant's
-- own workshop by construction (see check_attendance_mark), so no further check is needed.
-- Rows: every active participant (zeros included) plus archived participants who have a mark
-- that month. Aggregated here because PostgREST returns at most 1000 rows per request.
--
-- Security invoker, so RLS applies; the function also refuses non-admins itself, so the
-- report does not depend on the /admin route guard. Additive: no table changes.

create function public.monthly_attendance_totals(p_month date)
returns table (
  participant_id uuid,
  first_name text,
  last_name text,
  group_id uuid,
  group_name text,
  present_days integer,
  absent_days integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  month_start date := date_trunc('month', p_month)::date;
  month_end date := (date_trunc('month', p_month) + interval '1 month')::date;
begin
  if not (select public.is_admin()) then
    raise exception 'only the admin may read attendance totals' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.first_name,
    p.last_name,
    p.group_id,
    g.name,
    (count(m.day) filter (where m.status = 'present'))::integer,
    (count(m.day) filter (where m.status = 'absent'))::integer
  from public.participants p
  left join public.participant_groups g on g.id = p.group_id
  left join public.attendance_marks m
    on m.participant_id = p.id and m.day >= month_start and m.day < month_end
  group by p.id, p.first_name, p.last_name, p.group_id, g.name, p.archived_at
  having p.archived_at is null or count(m.day) > 0;
end;
$$;

revoke execute on function public.monthly_attendance_totals(date) from public, anon;
grant execute on function public.monthly_attendance_totals(date) to authenticated;
