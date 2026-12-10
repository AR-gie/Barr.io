create table public.barangay_page_content (
  id boolean primary key default true check (id),
  about_text text not null default '',
  officials jsonb not null default '[]'::jsonb
    check (jsonb_typeof(officials) = 'array'),
  updated_at timestamptz not null default now()
);

insert into public.barangay_page_content (id, about_text, officials)
values (
  true,
  'Welcome to our barangay. This page shares information about our community and its officials.',
  '[]'::jsonb
);

alter table public.barangay_page_content enable row level security;
revoke all on public.barangay_page_content from anon, authenticated;
grant select on public.barangay_page_content to anon, authenticated;
grant update on public.barangay_page_content to authenticated;
grant all on public.barangay_page_content to service_role;

create policy "Anyone can read barangay page content"
on public.barangay_page_content for select to anon, authenticated
using (true);

create policy "Staff with announcement permission can update barangay page content"
on public.barangay_page_content for update to authenticated
using ((select private.has_staff_permission('announcements.manage')))
with check ((select private.has_staff_permission('announcements.manage')));

create trigger audit_barangay_page_content
after insert or update or delete on public.barangay_page_content
for each row execute function private.log_staff_mutation();