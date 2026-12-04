alter table public.user_roles
  add column permission_codes text[] not null default '{}',
  add constraint user_roles_permission_codes_valid
    check (
      permission_codes <@ array[
        'requests.manage',
        'announcements.manage',
        'forms.manage',
        'records.view',
        'records.manage',
        'sessions.manage'
      ]::text[]
    ),
  add constraint user_roles_record_permissions_compatible
    check (
      not ('records.manage' = any(permission_codes))
      or 'forms.manage' = any(permission_codes)
    );

update public.user_roles
set permission_codes = case role
  when 'administrator' then array[
    'requests.manage',
    'announcements.manage',
    'forms.manage',
    'records.view',
    'records.manage',
    'sessions.manage'
  ]::text[]
  when 'service_desk' then array['requests.manage']::text[]
  when 'records_officer' then array[
    'forms.manage',
    'records.view',
    'records.manage'
  ]::text[]
  else '{}'::text[]
end;

create table private.staff_admin_guard (
  singleton boolean primary key default true check (singleton),
  administrator_count integer not null check (administrator_count >= 0)
);

insert into private.staff_admin_guard (singleton, administrator_count)
select true, count(*)::integer
from public.user_roles
where role = 'administrator';

create function private.guard_staff_administrator_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.role = 'administrator' then
      update private.staff_admin_guard
      set administrator_count = administrator_count + 1
      where singleton;
      if not found then
        raise exception 'Administrator account guard is not initialized';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.role = 'administrator' then
      update private.staff_admin_guard
      set administrator_count = administrator_count - 1
      where singleton and administrator_count > 1;
      if not found then
        raise exception 'At least one administrator account must remain active';
      end if;
    end if;
    return old;
  end if;

  if old.role <> 'administrator' and new.role = 'administrator' then
    update private.staff_admin_guard
    set administrator_count = administrator_count + 1
    where singleton;
    if not found then
      raise exception 'Administrator account guard is not initialized';
    end if;
  elsif old.role = 'administrator' and new.role <> 'administrator' then
    update private.staff_admin_guard
    set administrator_count = administrator_count - 1
    where singleton and administrator_count > 1;
    if not found then
      raise exception 'At least one administrator account must remain active';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_staff_administrator_count()
  from public, anon, authenticated;

create trigger guard_staff_administrator_count
before insert or update or delete on public.user_roles
for each row execute function private.guard_staff_administrator_count();

create function private.is_administrator()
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
      and role = 'administrator'
  );
$$;

create function private.has_staff_permission(permission_code text)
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
      and permission_code = any(permission_codes)
  );
$$;

revoke all on function private.is_administrator() from public;
revoke all on function private.has_staff_permission(text) from public;
grant execute on function private.is_administrator() to authenticated;
grant execute on function private.has_staff_permission(text) to authenticated;

create table public.staff_audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_username text not null,
  actor_display_name text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index staff_audit_logs_actor_created_idx
  on public.staff_audit_logs (actor_user_id, created_at desc);
create index staff_audit_logs_created_idx
  on public.staff_audit_logs (created_at desc);

alter table public.staff_audit_logs enable row level security;
revoke all on public.staff_audit_logs from anon, authenticated;
grant select on public.staff_audit_logs to authenticated;
grant all on public.staff_audit_logs to service_role;
grant usage, select on sequence public.staff_audit_logs_id_seq to service_role;

create policy "Staff can read their own audit events; administrators can read all"
on public.staff_audit_logs for select to authenticated
using (
  actor_user_id = (select auth.uid())
  or (select private.is_administrator())
);

create function private.log_staff_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.user_roles%rowtype;
  row_data jsonb;
  old_data jsonb;
  changed_fields text[];
  entity_id_value text;
  event_details jsonb;
begin
  if (select auth.uid()) is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  select *
  into actor
  from public.user_roles
  where user_id = (select auth.uid());

  if not found then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    row_data := to_jsonb(old);
  else
    row_data := to_jsonb(new);
  end if;

  if tg_op = 'UPDATE' then
    old_data := to_jsonb(old);
    select coalesce(array_agg(new_fields.key order by new_fields.key), '{}'::text[])
    into changed_fields
    from jsonb_each(row_data) as new_fields
    join jsonb_each(old_data) as old_fields using (key)
    where new_fields.value is distinct from old_fields.value
      and new_fields.key <> 'updated_at';
  else
    select coalesce(array_agg(fields.key order by fields.key), '{}'::text[])
    into changed_fields
    from jsonb_each(row_data) as fields
    where fields.key not in (
      'id',
      'auth_user_id',
      'visitor_token_hash',
      'attachment_paths',
      'details',
      'answers',
      'questions',
      'body',
      'contact',
      'residency',
      'name',
      'resident'
    );
  end if;

  entity_id_value := coalesce(
    row_data ->> 'id',
    row_data ->> 'user_id',
    row_data ->> 'reference_code'
  );
  event_details := jsonb_build_object('changed_fields', changed_fields);

  if tg_table_name = 'resident_requests' then
    event_details := event_details || jsonb_build_object(
      'reference_code', row_data ->> 'reference_code',
      'status', row_data ->> 'status'
    );
  elsif tg_table_name = 'user_roles' then
    event_details := event_details || jsonb_build_object(
      'username', row_data ->> 'username',
      'role', row_data ->> 'role',
      'permission_codes', row_data -> 'permission_codes'
    );
  elsif tg_table_name in ('announcements', 'custom_forms', 'submission_tables') then
    event_details := event_details || jsonb_build_object('name', coalesce(
      row_data ->> 'title',
      row_data ->> 'name'
    ));
  end if;

  insert into public.staff_audit_logs (
    actor_user_id,
    actor_username,
    actor_display_name,
    action,
    entity_type,
    entity_id,
    details
  )
  values (
    actor.user_id,
    actor.username,
    actor.display_name,
    lower(tg_table_name) || '.' || lower(tg_op),
    tg_table_name,
    entity_id_value,
    event_details
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.log_staff_mutation() from public, anon, authenticated;

create trigger audit_user_roles
after insert or update or delete on public.user_roles
for each row execute function private.log_staff_mutation();
create trigger audit_announcements
after insert or update or delete on public.announcements
for each row execute function private.log_staff_mutation();
create trigger audit_custom_forms
after insert or update or delete on public.custom_forms
for each row execute function private.log_staff_mutation();
create trigger audit_resident_requests
after insert or update or delete on public.resident_requests
for each row execute function private.log_staff_mutation();
create trigger audit_form_submissions
after insert or update or delete on public.form_submissions
for each row execute function private.log_staff_mutation();
create trigger audit_resident_sessions
after insert or update or delete on public.resident_sessions
for each row execute function private.log_staff_mutation();
create trigger audit_submission_tables
after insert or update or delete on public.submission_tables
for each row execute function private.log_staff_mutation();

drop policy if exists "Users can read their own role; admins can read all roles"
  on public.user_roles;
drop policy if exists "Admins can manage user roles" on public.user_roles;
drop policy if exists "Administrators can manage user roles"
  on public.user_roles;
revoke insert, update, delete on public.user_roles from authenticated;
create policy "Users can read their own role; administrators can read all roles"
on public.user_roles for select to authenticated
using (
  user_id = (select auth.uid())
  or (select private.is_administrator())
);

drop policy if exists "Admins can read resident sessions"
  on public.resident_sessions;
drop policy if exists "Admins can update resident sessions"
  on public.resident_sessions;
create policy "Staff with session permission can read resident sessions"
on public.resident_sessions for select to authenticated
using ((select private.has_staff_permission('sessions.manage')));
create policy "Staff with session permission can update resident sessions"
on public.resident_sessions for update to authenticated
using ((select private.has_staff_permission('sessions.manage')))
with check ((select private.has_staff_permission('sessions.manage')));

drop policy if exists "Admins can manage announcements"
  on public.announcements;
create policy "Staff with announcement permission can manage announcements"
on public.announcements for all to authenticated
using ((select private.has_staff_permission('announcements.manage')))
with check ((select private.has_staff_permission('announcements.manage')));

drop policy if exists "Residents can read active forms; admins can read all"
  on public.custom_forms;
drop policy if exists "Admins can manage custom forms" on public.custom_forms;
create policy "Residents can read active forms; staff can read managed forms"
on public.custom_forms for select to authenticated
using (
  status = 'active'
  or (select private.has_staff_permission('forms.manage'))
);
create policy "Staff with form permission can manage custom forms"
on public.custom_forms for all to authenticated
using ((select private.has_staff_permission('forms.manage')))
with check ((select private.has_staff_permission('forms.manage')));

drop policy if exists "Residents can read their own requests; admins can read all"
  on public.resident_requests;
drop policy if exists "Admins can update and delete requests"
  on public.resident_requests;
drop policy if exists "Admins can delete requests"
  on public.resident_requests;
create policy "Residents can read their own requests; staff can read all requests"
on public.resident_requests for select to authenticated
using (
  auth_user_id = (select auth.uid())
  or (select private.has_staff_permission('requests.manage'))
);
create policy "Staff with request permission can update requests"
on public.resident_requests for update to authenticated
using ((select private.has_staff_permission('requests.manage')))
with check ((select private.has_staff_permission('requests.manage')));
create policy "Staff with request permission can delete requests"
on public.resident_requests for delete to authenticated
using ((select private.has_staff_permission('requests.manage')));

drop policy if exists "Admins can read submission tables"
  on public.submission_tables;
drop policy if exists "Admins can create submission tables"
  on public.submission_tables;
drop policy if exists "Admins can update submission tables"
  on public.submission_tables;
drop policy if exists "Admins can delete non-permanent submission tables"
  on public.submission_tables;
create policy "Staff with records permission can read submission tables"
on public.submission_tables for select to authenticated
using (
  (select private.has_staff_permission('records.view'))
  or (select private.has_staff_permission('records.manage'))
);
create policy "Staff with records permission can create submission tables"
on public.submission_tables for insert to authenticated
with check ((select private.has_staff_permission('records.manage')));
create policy "Staff with records permission can update submission tables"
on public.submission_tables for update to authenticated
using ((select private.has_staff_permission('records.manage')))
with check ((select private.has_staff_permission('records.manage')));
create policy "Staff with records permission can delete non-permanent submission tables"
on public.submission_tables for delete to authenticated
using (
  (select private.has_staff_permission('records.manage'))
  and not permanent
);

drop policy if exists "Residents can read their own submissions; admins can read all"
  on public.form_submissions;
create policy "Residents can read their own submissions; staff can read records"
on public.form_submissions for select to authenticated
using (
  auth_user_id = (select auth.uid())
  or (select private.has_staff_permission('records.view'))
  or (select private.has_staff_permission('records.manage'))
);

drop policy if exists "Admins can upload announcement images"
  on storage.objects;
drop policy if exists "Admins can update announcement images"
  on storage.objects;
drop policy if exists "Admins can delete announcement images"
  on storage.objects;
create policy "Staff with announcement permission can upload announcement images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'announcements'
  and (select private.has_staff_permission('announcements.manage'))
);
create policy "Staff with announcement permission can update announcement images"
on storage.objects for update to authenticated
using (
  bucket_id = 'announcements'
  and (select private.has_staff_permission('announcements.manage'))
)
with check (
  bucket_id = 'announcements'
  and (select private.has_staff_permission('announcements.manage'))
);
create policy "Staff with announcement permission can delete announcement images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'announcements'
  and (select private.has_staff_permission('announcements.manage'))
);

drop policy if exists "Residents and admins can read form attachments"
  on storage.objects;
drop policy if exists "Residents and admins can delete form attachments"
  on storage.objects;
create policy "Residents and records staff can read form attachments"
on storage.objects for select to authenticated
using (
  bucket_id = 'form-attachments'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.has_staff_permission('records.view'))
    or (select private.has_staff_permission('records.manage'))
  )
);
create policy "Residents and records staff can delete form attachments"
on storage.objects for delete to authenticated
using (
  bucket_id = 'form-attachments'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.has_staff_permission('records.manage'))
  )
);

create or replace function public.renew_submission_table(
  source_id uuid,
  next_name text,
  next_description text
)
returns setof public.submission_tables
language plpgsql
security invoker
set search_path = ''
as $$
declare
  source_version integer;
  source_name text;
  renewed_table public.submission_tables;
begin
  if not (select private.has_staff_permission('records.manage')) then
    raise exception 'Records management permission is required';
  end if;

  update public.submission_tables
  set renewed = true
  where id = source_id
    and status = 'trash'
  returning version, name into source_version, source_name;

  if source_version is null then
    raise exception 'The trashed form table was not found';
  end if;

  insert into public.submission_tables (
    name,
    description,
    version,
    status,
    permanent
  )
  values (
    next_name,
    next_description,
    source_version + 1,
    'active',
    false
  )
  returning * into renewed_table;

  update public.custom_forms
  set title = next_name,
      description = next_description,
      status = 'active'
  where title = source_name;

  return next renewed_table;
end;
$$;

create or replace function public.set_submission_table_status(
  table_id uuid,
  next_status text
)
returns setof public.submission_tables
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.submission_tables;
begin
  if not (select private.has_staff_permission('records.manage')) then
    raise exception 'Records management permission is required';
  end if;
  if next_status not in ('active', 'disabled', 'trash') then
    raise exception 'Invalid form table status';
  end if;

  update public.submission_tables
  set status = next_status
  where id = table_id
    and permanent = false
  returning * into target;

  if target.id is null then
    raise exception 'The form table was not found or is permanent';
  end if;

  update public.custom_forms
  set status = next_status
  where title = target.name;

  return next target;
end;
$$;

create or replace function public.delete_submission_table(table_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not (select private.has_staff_permission('records.manage')) then
    raise exception 'Records management permission is required';
  end if;

  delete from public.submission_tables
  where id = table_id
    and permanent = false;

  if not found then
    raise exception 'The form table was not found or is permanent';
  end if;
end;
$$;