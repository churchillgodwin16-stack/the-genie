-- Paystack recurring subscription identity and duplicate protection.
-- Branch-only foundation: this migration is not applied to production.
alter table public.genie_user_subscriptions
  add column if not exists provider_customer_id text;

create unique index if not exists genie_user_subscriptions_provider_identity_uidx
  on public.genie_user_subscriptions (payment_provider, provider_subscription_id)
  where payment_provider is not null and provider_subscription_id is not null;

create index if not exists genie_user_subscriptions_provider_customer_idx
  on public.genie_user_subscriptions (payment_provider, provider_customer_id)
  where payment_provider is not null and provider_customer_id is not null;
