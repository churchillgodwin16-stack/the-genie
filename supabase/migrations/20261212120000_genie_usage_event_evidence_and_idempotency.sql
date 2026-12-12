alter table public.genie_ai_usage_events
  add column if not exists provider_event_id text,
  add column if not exists accounting_source text not null default 'legacy',
  add column if not exists billing_status text not null default 'unverified',
  add column if not exists pricing_version text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'genie_ai_usage_events_user_feature_provider_event_key'
      and conrelid = 'public.genie_ai_usage_events'::regclass
  ) then
    alter table public.genie_ai_usage_events
      add constraint genie_ai_usage_events_user_feature_provider_event_key
      unique (user_id, feature, provider_event_id);
  end if;
end $$;

comment on column public.genie_ai_usage_events.provider_event_id is
  'Provider response/event identifier used for idempotent usage ingestion; nullable for legacy/session summary events.';
comment on column public.genie_ai_usage_events.accounting_source is
  'Origin of usage data: legacy, client_reported, server_sideband, or provider_reconciled.';
comment on column public.genie_ai_usage_events.billing_status is
  'Evidence state: unverified, estimated, confirmed, or reconciled. Never settle wallets from unverified client telemetry.';
comment on column public.genie_ai_usage_events.pricing_version is
  'Version identifier for the server-side pricing catalogue used for this estimate.';
