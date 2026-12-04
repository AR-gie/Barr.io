create or replace function private.has_staff_permission(permission_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid())
      and (
        role = 'administrator'
        or permission_code = any(permission_codes)
      )
  );
$$;