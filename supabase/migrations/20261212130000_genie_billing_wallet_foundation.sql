create table if not exists public.genie_billing_plans (
  id uuid primary key default gen_random_uuid(),
  plan_code text not null,
  plan_version integer not null default 1,
  display_name text not null,
  currency char(3) not null default 'NGN',
  price_minor_units bigint,
  included_allowance_micro_usd bigint,
  billing_interval text not null default 'monthly',
  is_active boolean not null default false,
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  constraint genie_billing_plans_code_version_key unique (plan_code, plan_version),
  constraint genie_billing_plans_price_nonnegative check (price_minor_units is null or price_minor_units >= 0),
  constraint genie_billing_plans_allowance_nonnegative check (included_allowance_micro_usd is null or included_allowance_micro_usd >= 0),
  constraint genie_billing_plans_interval_check check (billing_interval in ('monthly','annual','none')),
  constraint genie_billing_plans_window_check check (effective_to is null or effective_to >= effective_from)
);
insert into public.genie_billing_plans (plan_code, plan_version, display_name, currency, price_minor_units, included_allowance_micro_usd, billing_interval, is_active)
values ('free',1,'Free','NGN',0,null,'monthly',false),('standard',1,'Standard','NGN',null,null,'monthly',false),('plus',1,'Plus','NGN',null,null,'monthly',false)
on conflict (plan_code, plan_version) do nothing;

create table if not exists public.genie_user_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 plan_id uuid not null references public.genie_billing_plans(id),
 status text not null default 'pending',
 current_period_start timestamptz,
 current_period_end timestamptz,
 cancel_at_period_end boolean not null default false,
 payment_provider text,
 provider_subscription_id text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint genie_user_subscriptions_status_check check (status in ('pending','trialing','active','past_due','cancelled','expired','incomplete'))
);
create unique index if not exists genie_one_current_subscription_per_user on public.genie_user_subscriptions(user_id) where status in ('trialing','active','past_due');

create table if not exists public.genie_wallet_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 included_balance_micro_usd bigint not null default 0 check (included_balance_micro_usd >= 0),
 topup_balance_micro_usd bigint not null default 0 check (topup_balance_micro_usd >= 0),
 updated_at timestamptz not null default now()
);
create table if not exists public.genie_wallet_lots (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 bucket text not null check (bucket in ('included','topup','promotional','adjustment')),
 source_type text not null check (source_type in ('subscription','topup_purchase','promotion','admin_adjustment','refund')),
 source_reference text,
 granted_micro_usd bigint not null check (granted_micro_usd >= 0),
 remaining_micro_usd bigint not null check (remaining_micro_usd >= 0 and remaining_micro_usd <= granted_micro_usd),
 expires_at timestamptz,
 idempotency_key text not null unique,
 created_at timestamptz not null default now()
);
create index if not exists genie_wallet_lots_user_expiry_idx on public.genie_wallet_lots(user_id, expires_at);

create table if not exists public.genie_ai_usage_reservations (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 idempotency_key text not null,
 feature text not null,
 estimated_cost_micro_usd bigint not null check (estimated_cost_micro_usd >= 0),
 reserved_cost_micro_usd bigint not null default 0 check (reserved_cost_micro_usd >= 0),
 settled_cost_micro_usd bigint check (settled_cost_micro_usd is null or settled_cost_micro_usd >= 0),
 status text not null default 'reserved' check (status in ('reserved','settled','released','expired','failed')),
 provider_event_id text,
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 settled_at timestamptz,
 constraint genie_ai_reservations_idempotency_key unique (user_id, idempotency_key)
);
create index if not exists genie_ai_reservations_user_status_idx on public.genie_ai_usage_reservations(user_id, status, created_at desc);

create table if not exists public.genie_wallet_ledger (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 lot_id uuid references public.genie_wallet_lots(id) on delete set null,
 reservation_id uuid references public.genie_ai_usage_reservations(id) on delete set null,
 entry_type text not null check (entry_type in ('grant','reserve','settle','release','expire','topup','refund','adjustment')),
 bucket text check (bucket is null or bucket in ('included','topup','promotional','adjustment')),
 amount_micro_usd bigint not null,
 idempotency_key text not null unique,
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists genie_wallet_ledger_user_created_idx on public.genie_wallet_ledger(user_id, created_at desc);

create table if not exists public.genie_company_ai_budget (
 singleton_id smallint primary key default 1 check (singleton_id = 1),
 free_user_monthly_cap_micro_usd bigint not null default 0 check (free_user_monthly_cap_micro_usd >= 0),
 free_user_monthly_spend_micro_usd bigint not null default 0 check (free_user_monthly_spend_micro_usd >= 0),
 period_start timestamptz not null default date_trunc('month', now()),
 emergency_stop boolean not null default false,
 updated_at timestamptz not null default now()
);
insert into public.genie_company_ai_budget(singleton_id) values (1) on conflict (singleton_id) do nothing;

alter table public.genie_ai_usage_events
 add column if not exists reservation_id uuid references public.genie_ai_usage_reservations(id) on delete set null,
 add column if not exists provider_request_id text,
 add column if not exists actual_cost_micro_usd bigint;
create index if not exists genie_ai_usage_events_reservation_idx on public.genie_ai_usage_events(reservation_id) where reservation_id is not null;

do $$
declare t text;
begin
 foreach t in array array['genie_billing_plans','genie_user_subscriptions','genie_wallet_accounts','genie_wallet_lots','genie_ai_usage_reservations','genie_wallet_ledger','genie_company_ai_budget'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from anon, authenticated',t);
  execute format('grant all on table public.%I to service_role',t);
 end loop;
end $$;
revoke all on table public.genie_ai_usage_events from anon, authenticated;
grant all on table public.genie_ai_usage_events to service_role;
comment on table public.genie_wallet_lots is 'Separate allowance and top-up credit lots so expiry is transparent and each grant can have its own expiry date.';
comment on table public.genie_ai_usage_reservations is 'Server-side pre-request usage reservations; settle only from verified provider usage.';
comment on table public.genie_wallet_ledger is 'Immutable wallet history in integer micro-USD; positive values credit and negative values debit.';
comment on table public.genie_company_ai_budget is 'Company-wide AI emergency stop and free-user monthly budget; zero cap means no free cloud AI allowance until explicitly configured.';
