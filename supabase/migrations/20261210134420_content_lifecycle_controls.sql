alter table public.announcements
  add column if not exists status text not null default 'active';

alter table public.announcements
  drop constraint if exists announcements_status_check;
alter table public.announcements
  add constraint announcements_status_check
  check (status in ('active', 'disabled', 'trash'));

drop policy if exists "Signed-in users can read published announcements"
  on public.announcements;
drop policy if exists "Residents can read announcements outside Trash"
  on public.announcements;
create policy "Residents can read announcements outside Trash"
on public.announcements for select to anon, authenticated
using (status in ('active', 'disabled'));

drop policy if exists "Staff with announcement permission can manage announcements"
  on public.announcements;
drop policy if exists "Staff with announcement permission can insert announcements"
  on public.announcements;
create policy "Staff with announcement permission can insert announcements"
on public.announcements for insert to authenticated
with check ((select private.has_staff_permission('announcements.manage')));
drop policy if exists "Staff with announcement permission can update announcements"
  on public.announcements;
create policy "Staff with announcement permission can update announcements"
on public.announcements for update to authenticated
using ((select private.has_staff_permission('announcements.manage')))
with check ((select private.has_staff_permission('announcements.manage')));
drop policy if exists "Staff can delete announcements in Trash"
  on public.announcements;
create policy "Staff can delete announcements in Trash"
on public.announcements for delete to authenticated
using (
  status = 'trash'
  and (select private.has_staff_permission('announcements.manage'))
);

drop policy if exists "Residents can read active forms; staff can read managed forms"
  on public.custom_forms;
drop policy if exists "Anonymous visitors can read active forms"
  on public.custom_forms;
drop policy if exists "Residents can read visible forms; staff can read managed forms"
  on public.custom_forms;
create policy "Residents can read visible forms; staff can read managed forms"
on public.custom_forms for select to authenticated
using (
  status in ('active', 'disabled')
  or (select private.has_staff_permission('forms.manage'))
);
drop policy if exists "Anonymous visitors can read visible forms"
  on public.custom_forms;
create policy "Anonymous visitors can read visible forms"
on public.custom_forms for select to anon
using (status in ('active', 'disabled'));

drop policy if exists "Staff with form permission can manage custom forms"
  on public.custom_forms;
drop policy if exists "Staff with form permission can insert custom forms"
  on public.custom_forms;
create policy "Staff with form permission can insert custom forms"
on public.custom_forms for insert to authenticated
with check ((select private.has_staff_permission('forms.manage')));
drop policy if exists "Staff with form permission can update custom forms"
  on public.custom_forms;
create policy "Staff with form permission can update custom forms"
on public.custom_forms for update to authenticated
using ((select private.has_staff_permission('forms.manage')))
with check ((select private.has_staff_permission('forms.manage')));
drop policy if exists "Staff can delete custom forms in Trash"
  on public.custom_forms;
create policy "Staff can delete custom forms in Trash"
on public.custom_forms for delete to authenticated
using (
  status = 'trash'
  and (select private.has_staff_permission('forms.manage'))
);

create or replace function private.sync_custom_form_submission_table()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.submission_tables as target
  set
    name = new.title,
    description = coalesce(
      nullif(new.description, ''),
      'Resident submissions collected for this custom form.'
    ),
    status = new.status
  where target.id = (
    select candidate.id
    from public.submission_tables as candidate
    where candidate.name = old.title
    order by candidate.version desc, candidate.created_at desc
    limit 1
  );
  return new;
end;
$$;

revoke all on function private.sync_custom_form_submission_table() from public;
drop trigger if exists custom_forms_sync_submission_table
  on public.custom_forms;
create trigger custom_forms_sync_submission_table
after update of title, description, status on public.custom_forms
for each row execute function private.sync_custom_form_submission_table();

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

  if new.custom_form_id is not null and not exists (
    select 1
    from public.custom_forms
    where id = new.custom_form_id
      and status = 'active'
  ) then
    raise exception 'This form is not accepting submissions';
  end if;

  if new.custom_form_id is null and exists (
    select 1
    from public.custom_forms
    where title = new.form_title
      and status <> 'active'
  ) then
    raise exception 'This form is not accepting submissions';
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