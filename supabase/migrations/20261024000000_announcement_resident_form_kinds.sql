alter table public.announcements
  add column if not exists linked_form_kind text
  check (
    linked_form_kind is null
    or linked_form_kind in (
      'barangay-registry',
      'voter-registry',
      'senior-beneficiary',
      'inclusion-beneficiary',
      'residency',
      'feedback-personal',
      'feedback-private'
    )
  );