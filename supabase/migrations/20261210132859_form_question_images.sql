insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'form-question-images',
  'form-question-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Staff with forms permission can upload form question images"
  on storage.objects;
create policy "Staff with forms permission can upload form question images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'form-question-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.has_staff_permission('forms.manage'))
);

drop policy if exists "Staff with forms permission can delete form question images"
  on storage.objects;
create policy "Staff with forms permission can delete form question images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'form-question-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.has_staff_permission('forms.manage'))
);