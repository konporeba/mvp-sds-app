-- Every signed-in user (the admin and caregivers) may set their own first and last name, shown
-- in the app instead of their email. Only through this function: the profiles UPDATE policy stays
-- admin-only, so a caregiver still cannot change their role or workshop. The profiles checks
-- (trimmed, 1–80 characters) apply.

create function public.update_own_name(p_first_name text, p_last_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  update public.profiles
  set first_name = p_first_name, last_name = p_last_name
  where id = (select auth.uid());

  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.update_own_name(text, text) is 'Sets the caller''s own first and last name; nothing else.';

revoke execute on function public.update_own_name(text, text) from public, anon;
grant execute on function public.update_own_name(text, text) to authenticated;
