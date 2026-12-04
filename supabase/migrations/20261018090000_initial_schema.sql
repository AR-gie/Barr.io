create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table public.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  email text not null unique,
  role text not null check (role in ('administrator', 'service_desk', 'records_officer')),
  created_at timestamptz not null default now()
);

create table public.resident_sessions (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid references auth.users (id) on delete set null,
  name text not null,
  contact text not null,
  residency text not null,
  visitor_token_hash text not null unique,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint resident_sessions_end_after_start
    check (ended_at is null or ended_at >= started_at)
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  tag text not null,
  title text not null,
  body text not null,
  image_path text,
  published_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id) on delete restrict
);

create table public.custom_forms (
  id uuid primary key default gen_random_uuid(),
  title text not null unique,
  description text not null default '',
  questions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(questions) = 'array'),
  status text not null default 'active'
    check (status in ('active', 'disabled', 'trash')),
  version integer not null default 1 check (version > 0),
  renewed boolean not null default false,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.resident_requests (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  resident text not null,
  document text not null,
  copies integer not null default 1 check (copies > 0),
  details jsonb not null default '[]'::jsonb
    check (jsonb_typeof(details) = 'array'),
  attachment_paths text[] not null default '{}',
  status text not null default 'Requested'
    check (status in (
      'Received', 'Cancelled', 'Unavailable', 'Ready to go', 'Pending',
      'Processing', 'Requested', 'To be announced', 'Completed'
    )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.submission_tables (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default 'Resident submissions collected for this form.',
  version integer not null default 1 check (version > 0),
  status text not null default 'active'
    check (status in ('active', 'disabled', 'trash')),
  renewed boolean not null default false,
  permanent boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  submission_table_id uuid references public.submission_tables (id) on delete cascade,
  custom_form_id uuid references public.custom_forms (id) on delete set null,
  submission_type text not null
    check (submission_type in ('application', 'complaint', 'feedback', 'help', 'custom')),
  form_title text not null,
  resident text not null,
  answers jsonb not null default '[]'::jsonb
    check (jsonb_typeof(answers) = 'array'),
  attachment_paths text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index resident_sessions_user_started_idx
  on public.resident_sessions (auth_user_id, started_at desc);
create index announcements_created_by_idx
  on public.announcements (created_by);
create index custom_forms_created_by_idx
  on public.custom_forms (created_by);
create index resident_requests_user_created_idx
  on public.resident_requests (auth_user_id, created_at desc);
create index form_submissions_user_created_idx
  on public.form_submissions (auth_user_id, created_at desc);
create index form_submissions_table_created_idx
  on public.form_submissions (submission_table_id, created_at desc);
create index form_submissions_custom_form_idx
  on public.form_submissions (custom_form_id);
create index form_submissions_type_created_idx
  on public.form_submissions (submission_type, created_at desc);
create index form_submissions_title_created_idx
  on public.form_submissions (form_title, created_at desc);
create index custom_forms_status_created_idx
  on public.custom_forms (status, created_at desc);

create function private.is_admin()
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
      and role in ('administrator', 'service_desk', 'records_officer')
  );
$$;

revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create function private.prepare_form_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin())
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

create function private.create_custom_form_table()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.submission_tables (name, description)
  values (
    new.title,
    coalesce(
      nullif(new.description, ''),
      'Resident submissions collected for this custom form.'
    )
  );
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public;
revoke all on function private.prepare_form_submission() from public;
revoke all on function private.create_custom_form_table() from public;

create trigger custom_forms_set_updated_at
before update on public.custom_forms
for each row execute function private.set_updated_at();

create trigger resident_requests_set_updated_at
before update on public.resident_requests
for each row execute function private.set_updated_at();

create trigger form_submissions_prepare
before insert on public.form_submissions
for each row execute function private.prepare_form_submission();

create trigger custom_forms_create_submission_table
after insert on public.custom_forms
for each row execute function private.create_custom_form_table();

create function public.renew_submission_table(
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
  if not (select private.is_admin()) then
    raise exception 'Administrator access is required';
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

create function public.set_submission_table_status(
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
  if not (select private.is_admin()) then
    raise exception 'Administrator access is required';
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

create function public.delete_submission_table(table_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Administrator access is required';
  end if;

  delete from public.submission_tables
  where id = table_id
    and permanent = false;

  if not found then
    raise exception 'The form table was not found or is permanent';
  end if;
end;
$$;

revoke all on function public.renew_submission_table(uuid, text, text) from public;
grant execute on function public.renew_submission_table(uuid, text, text) to authenticated;
revoke all on function public.set_submission_table_status(uuid, text) from public;
grant execute on function public.set_submission_table_status(uuid, text) to authenticated;
revoke all on function public.delete_submission_table(uuid) from public;
grant execute on function public.delete_submission_table(uuid) to authenticated;

alter table public.user_roles enable row level security;
alter table public.resident_sessions enable row level security;
alter table public.announcements enable row level security;
alter table public.custom_forms enable row level security;
alter table public.resident_requests enable row level security;
alter table public.submission_tables enable row level security;
alter table public.form_submissions enable row level security;

grant select, insert, update, delete on public.user_roles to authenticated;
revoke all on public.resident_sessions from anon, authenticated;
grant select (
  id,
  auth_user_id,
  name,
  contact,
  residency,
  started_at,
  ended_at
) on public.resident_sessions to authenticated;
grant update (ended_at) on public.resident_sessions to authenticated;
grant all on public.resident_sessions to service_role;
grant select, insert, update, delete on public.announcements to authenticated;
grant select, insert, update, delete on public.custom_forms to authenticated;
revoke all on public.announcements, public.custom_forms from anon;
grant select on public.announcements, public.custom_forms to anon;
grant select, insert on public.resident_requests to authenticated;
grant update, delete on public.resident_requests to authenticated;
grant select, insert, update, delete on public.submission_tables to authenticated;
grant select, insert on public.form_submissions to authenticated;

create policy "Users can read their own role; admins can read all roles"
on public.user_roles for select to authenticated
using ((select auth.uid()) = user_id or (select private.is_admin()));

create policy "Admins can manage user roles"
on public.user_roles for all to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "Admins can read resident sessions"
on public.resident_sessions for select to authenticated
using ((select private.is_admin()));

create policy "Admins can update resident sessions"
on public.resident_sessions for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "Signed-in users can read published announcements"
on public.announcements for select to anon, authenticated
using (true);

create policy "Admins can manage announcements"
on public.announcements for all to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "Residents can read active forms; admins can read all"
on public.custom_forms for select to authenticated
using (status = 'active' or (select private.is_admin()));

create policy "Anonymous visitors can read active forms"
on public.custom_forms for select to anon
using (status = 'active');

create policy "Admins can manage custom forms"
on public.custom_forms for all to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "Residents can read their own requests; admins can read all"
on public.resident_requests for select to authenticated
using ((select auth.uid()) = auth_user_id or (select private.is_admin()));

create policy "Anonymous residents can create their own requests"
on public.resident_requests for insert to authenticated
with check (
  (select auth.uid()) = auth_user_id
  and (select auth.jwt() ->> 'is_anonymous') = 'true'
);

create policy "Admins can update and delete requests"
on public.resident_requests for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "Admins can delete requests"
on public.resident_requests for delete to authenticated
using ((select private.is_admin()));

create policy "Admins can read submission tables"
on public.submission_tables for select to authenticated
using ((select private.is_admin()));

create policy "Admins can create submission tables"
on public.submission_tables for insert to authenticated
with check ((select private.is_admin()));

create policy "Admins can update submission tables"
on public.submission_tables for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "Admins can delete non-permanent submission tables"
on public.submission_tables for delete to authenticated
using ((select private.is_admin()) and not permanent);

create policy "Residents can read their own submissions; admins can read all"
on public.form_submissions for select to authenticated
using ((select auth.uid()) = auth_user_id or (select private.is_admin()));

create policy "Anonymous residents can create their own submissions"
on public.form_submissions for insert to authenticated
with check (
  (select auth.uid()) = auth_user_id
  and (select auth.jwt() ->> 'is_anonymous') = 'true'
);

insert into public.submission_tables (name, description, permanent)
values (
  'Ask for Help',
  'Permanent resident support requests submitted from the login help page.',
  true
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'announcements',
  'announcements',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'form-attachments',
  'form-attachments',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Anyone can view announcement images"
on storage.objects for select to public
using (bucket_id = 'announcements');

create policy "Admins can upload announcement images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'announcements'
  and (select private.is_admin())
);

create policy "Admins can update announcement images"
on storage.objects for update to authenticated
using (bucket_id = 'announcements' and (select private.is_admin()))
with check (bucket_id = 'announcements' and (select private.is_admin()));

create policy "Admins can delete announcement images"
on storage.objects for delete to authenticated
using (bucket_id = 'announcements' and (select private.is_admin()));

create policy "Residents can upload their own form attachments"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'form-attachments'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select auth.jwt() ->> 'is_anonymous') = 'true'
);

create policy "Residents and admins can read form attachments"
on storage.objects for select to authenticated
using (
  bucket_id = 'form-attachments'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.is_admin())
  )
);

create policy "Residents and admins can delete form attachments"
on storage.objects for delete to authenticated
using (
  bucket_id = 'form-attachments'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.is_admin())
  )
);
