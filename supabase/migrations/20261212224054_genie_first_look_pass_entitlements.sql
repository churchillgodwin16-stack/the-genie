create table if not exists public.genie_first_look_pass_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payment_order_id uuid not null unique references public.genie_payment_orders(id) on delete restrict,
  status text not null default 'active' check (status in ('active','consumed','expired','revoked')),
  sessions_allowed smallint not null default 1 check (sessions_allowed between 1 and 5),
  sessions_used smallint not null default 0 check (sessions_used between 0 and sessions_allowed),
  max_duration_seconds integer check (max_duration_seconds is null or max_duration_seconds between 30 and 600),
  max_cost_micro_usd bigint check (max_cost_micro_usd is null or max_cost_micro_usd > 0),
  expires_at timestamptz not null,
  activated_at timestamptz not null default now(),
  consumed_at timestamptz,
  revoked_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint genie_first_look_pass_one_per_user unique(user_id)
);
create index if not exists genie_first_look_pass_status_expiry_idx
  on public.genie_first_look_pass_entitlements(status,expires_at);
alter table public.genie_first_look_pass_entitlements enable row level security;
revoke all on public.genie_first_look_pass_entitlements from public,anon,authenticated;
grant all on public.genie_first_look_pass_entitlements to service_role;
