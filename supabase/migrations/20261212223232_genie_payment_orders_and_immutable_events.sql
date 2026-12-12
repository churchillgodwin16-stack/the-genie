create table if not exists public.genie_payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_type text not null check (order_type in ('subscription','topup','first_look_pass')),
  plan_id uuid references public.genie_billing_plans(id) on delete restrict,
  subscription_id uuid references public.genie_user_subscriptions(id) on delete set null,
  wallet_lot_id uuid references public.genie_wallet_lots(id) on delete set null,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency = upper(currency)),
  status text not null default 'created'
    check (status in ('created','pending','paid','failed','expired','cancelled','partially_refunded','refunded')),
  payment_provider text,
  provider_reference text,
  provider_customer_id text,
  checkout_url text,
  idempotency_key text not null,
  expires_at timestamptz,
  paid_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint genie_payment_orders_idempotency_unique unique(user_id,idempotency_key),
  constraint genie_payment_orders_provider_reference_check
    check (provider_reference is null or payment_provider is not null)
);
create unique index if not exists genie_payment_orders_provider_reference_unique
  on public.genie_payment_orders(payment_provider,provider_reference)
  where provider_reference is not null;
create index if not exists genie_payment_orders_user_status_created_idx
  on public.genie_payment_orders(user_id,status,created_at desc);

create table if not exists public.genie_payment_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.genie_payment_orders(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  payment_provider text not null,
  provider_event_id text not null,
  provider_reference text,
  event_type text not null,
  event_status text,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  fee_minor bigint not null default 0 check (fee_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  net_minor bigint check (net_minor is null or net_minor >= 0),
  currency char(3) not null check (currency = upper(currency)),
  signature_valid boolean not null default false,
  verified_at timestamptz,
  payload_digest text,
  metadata jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  constraint genie_payment_events_provider_event_unique unique(payment_provider,provider_event_id)
);
create index if not exists genie_payment_events_order_received_idx
  on public.genie_payment_events(order_id,received_at desc);
create index if not exists genie_payment_events_user_received_idx
  on public.genie_payment_events(user_id,received_at desc);
create index if not exists genie_payment_events_provider_reference_idx
  on public.genie_payment_events(payment_provider,provider_reference);

create or replace function public.prevent_genie_payment_event_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'Genie payment events are append-only.';
end;
$$;
revoke all on function public.prevent_genie_payment_event_mutation() from public,anon,authenticated,service_role;
drop trigger if exists genie_payment_events_immutable on public.genie_payment_events;
create trigger genie_payment_events_immutable
before update or delete on public.genie_payment_events
for each row execute function public.prevent_genie_payment_event_mutation();

alter table public.genie_payment_orders enable row level security;
alter table public.genie_payment_events enable row level security;
revoke all on public.genie_payment_orders,public.genie_payment_events from public,anon,authenticated;
grant all on public.genie_payment_orders,public.genie_payment_events to service_role;
