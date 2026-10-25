-- Ends every session of a caregiver (a password reset must lock out a lost phone).
-- supabase-js has no admin call to sign a user out by id, so the admin's own client calls
-- this function; deleting from auth.sessions also removes the refresh tokens (cascade), after
-- which getUser() answers session_not_found for the old access tokens.
-- Additive: no table is created or changed, so the currently deployed code is unaffected.

create or replace function public.end_user_sessions(target uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'only the admin may end sessions' using errcode = '42501';
  end if;

  -- Caregivers only: the admin's own sessions are never ended from here.
  if not exists (select 1 from public.profiles where id = target and role = 'caregiver') then
    raise exception 'no such caregiver' using errcode = 'P0002';
  end if;

  delete from auth.sessions where user_id = target;
end;
$$;

revoke execute on function public.end_user_sessions(uuid) from public, anon;
grant execute on function public.end_user_sessions(uuid) to authenticated;
