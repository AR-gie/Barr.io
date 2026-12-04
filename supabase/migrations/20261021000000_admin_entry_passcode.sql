create table public.admin_entry_passcodes (
  id boolean primary key default true check (id),
  salt text not null,
  passcode_hash text not null,
  iterations integer not null check (iterations >= 100000),
  updated_at timestamptz not null default now()
);

alter table public.admin_entry_passcodes enable row level security;

revoke all on public.admin_entry_passcodes from public, anon, authenticated;
grant select, insert, update on public.admin_entry_passcodes to service_role;

insert into public.admin_entry_passcodes (id, salt, passcode_hash, iterations)
values (
  true,
  'zeSYdjUy3FpYTCZHWlQ+Yg==',
  'eRe8Onrt5Ojzu1EC2SUyHvS0/5Qox2Y+b+Ewtqcd/qw=',
  310000
);