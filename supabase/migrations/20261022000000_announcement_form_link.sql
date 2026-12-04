alter table public.announcements
  add column if not exists linked_form_id uuid
  references public.custom_forms (id)
  on delete set null;

create index if not exists announcements_linked_form_id_idx
  on public.announcements (linked_form_id)
  where linked_form_id is not null;