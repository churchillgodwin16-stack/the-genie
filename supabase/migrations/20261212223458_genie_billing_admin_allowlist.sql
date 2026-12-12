create table if not exists public.genie_billing_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','finance','support')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
alter table public.genie_billing_admins enable row level security;
revoke all on public.genie_billing_admins from public,anon,authenticated;
grant all on public.genie_billing_admins to service_role;
