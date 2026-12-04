alter table public.announcements
  add column if not exists external_url text
  check (external_url is null or external_url ~* '^https?://');