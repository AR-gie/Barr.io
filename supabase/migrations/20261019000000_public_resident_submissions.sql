alter table public.resident_requests
  alter column auth_user_id drop not null,
  add column resident_session_id uuid
    references public.resident_sessions (id) on delete set null,
  add constraint resident_requests_owner_or_session_check
    check (auth_user_id is not null or resident_session_id is not null);

alter table public.form_submissions
  alter column auth_user_id drop not null,
  add column resident_session_id uuid
    references public.resident_sessions (id) on delete set null,
  add constraint form_submissions_owner_or_session_check
    check (auth_user_id is not null or resident_session_id is not null);

create index resident_requests_session_created_idx
  on public.resident_requests (resident_session_id, created_at desc);

create index form_submissions_session_created_idx
  on public.form_submissions (resident_session_id, created_at desc);

create or replace function private.prepare_form_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.auth_user_id is null then
    if (select auth.jwt() ->> 'role') is distinct from 'service_role' then
      raise exception 'Unauthenticated submissions must use the resident submission service';
    end if;
  elsif not (select private.is_admin())
    and (
      new.auth_user_id <> (select auth.uid())
      or (select auth.jwt() ->> 'is_anonymous') is distinct from 'true'
    )
  then
    raise exception 'Only anonymous resident sessions can submit forms';
  end if;

  select id
  into new.submission_table_id
  from public.submission_tables
  where name = new.form_title
  order by version desc, created_at desc
  limit 1;

  if new.submission_table_id is null then
    insert into public.submission_tables (name)
    values (new.form_title)
    returning id into new.submission_table_id;
  end if;

  if exists (
    select 1
    from public.submission_tables
    where id = new.submission_table_id
      and status <> 'active'
  ) then
    raise exception 'This form is not accepting submissions';
  end if;

  return new;
end;
$$;