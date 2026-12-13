-- Paystack product catalog: prices and value grants are server-controlled.
-- No products are inserted or activated by this migration.
create table if not exists public.genie_payment_products (
  id uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  order_type text not null check (order_type in ('first_look_pass','subscription','topup')),
  display_name text not null,
  currency char(3) not null default 'NGN' check (currency = upper(currency)),
  amount_minor bigint not null check (amount_minor > 0),
  plan_id uuid references public.genie_billing_plans(id) on delete restrict,
  paystack_plan_code text,
  wallet_credit_micro_usd bigint,
  pass_max_duration_seconds integer,
  pass_max_cost_micro_usd bigint,
  pass_validity_days integer,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint genie_payment_products_type_config_check check (
    (order_type='first_look_pass' and plan_id is null and paystack_plan_code is null and wallet_credit_micro_usd is null
      and pass_max_duration_seconds is not null and pass_max_duration_seconds between 30 and 600
      and pass_max_cost_micro_usd is not null and pass_max_cost_micro_usd > 0
      and pass_validity_days is not null and pass_validity_days between 1 and 30)
    or
    (order_type='subscription' and plan_id is not null and paystack_plan_code is not null and length(paystack_plan_code)>0 and wallet_credit_micro_usd is null
      and pass_max_duration_seconds is null and pass_max_cost_micro_usd is null and pass_validity_days is null)
    or
    (order_type='topup' and plan_id is null and paystack_plan_code is null and wallet_credit_micro_usd is not null and wallet_credit_micro_usd > 0
      and pass_max_duration_seconds is null and pass_max_cost_micro_usd is null and pass_validity_days is null)
  )
);
alter table public.genie_payment_products enable row level security;
revoke all on public.genie_payment_products from public, anon, authenticated;
grant select on public.genie_payment_products to service_role;
grant insert, update, delete on public.genie_payment_products to service_role;
create index if not exists genie_payment_products_active_idx
  on public.genie_payment_products(order_type,product_code) where is_active=true;
