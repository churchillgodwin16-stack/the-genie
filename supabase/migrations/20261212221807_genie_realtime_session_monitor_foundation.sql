create table if not exists public.genie_realtime_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_session_id text not null unique,
  provider_call_id text unique,
  model text not null,
  feature text not null check (feature in ('realtime_voice','realtime_camera')),
  status text not null default 'issued'
    check (status in ('issued','attached','closed','monitor_failed','setup_failed','unverified')),
  finalization_status text not null default 'pending'
    check (finalization_status in ('pending','confirmed','unconfirmed')),
  max_duration_seconds integer not null default 600
    check (max_duration_seconds between 30 and 3600),
  reservation_id uuid references public.genie_ai_usage_reservations(id) on delete set null,
  monitor_nonce uuid not null default gen_random_uuid(),
  cumulative_usage jsonb not null default '{}'::jsonb,
  total_cost_micro_usd bigint not null default 0 check (total_cost_micro_usd >= 0),
  final_usage jsonb,
  last_provider_event_id text,
  monitor_error text,
  created_at timestamptz not null default now(),
  attached_at timestamptz,
  closed_at timestamptz
);
create index if not exists genie_realtime_sessions_user_created_idx
  on public.genie_realtime_sessions(user_id,created_at desc);
create index if not exists genie_realtime_sessions_status_created_idx
  on public.genie_realtime_sessions(status,created_at);
alter table public.genie_realtime_sessions enable row level security;
revoke all on public.genie_realtime_sessions from public,anon,authenticated;
grant all on public.genie_realtime_sessions to service_role;
