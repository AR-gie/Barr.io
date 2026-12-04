do $$
begin
  if exists (select 1 from public.user_roles) then
    raise exception
      'Username migration requires existing staff accounts to be migrated to username-based Auth aliases first.';
  end if;
end;
$$;

alter table public.form_submissions
  drop constraint form_submissions_owner_or_session_check,
  add constraint form_submissions_owner_or_session_check
    check (
      auth_user_id is not null
      or resident_session_id is not null
      or submission_type = 'help'
    );

alter table public.user_roles
  add column username text not null,
  add constraint user_roles_username_key unique (username),
  add constraint user_roles_username_format
    check (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
  drop column email;
