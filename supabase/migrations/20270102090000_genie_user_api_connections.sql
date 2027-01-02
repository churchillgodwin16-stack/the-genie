-- Per-user OpenAI API credentials for CAM ERA.
-- The encryption key is held only in Supabase Edge Function secrets.
create table if not exists public.genie_user_api_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'openai' check (provider = 'openai'),
  encrypted_api_key text not null,
  encryption_iv text not null,
  key_last_four text not null,
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.genie_user_api_connections enable row level security;

-- No direct browser access. Only the authenticated Edge Function uses the
-- service role to read/write encrypted credentials.
revoke all on table public.genie_user_api_connections from anon, authenticated;
grant all on table public.genie_user_api_connections to service_role;

comment on table public.genie_user_api_connections is
  'Encrypted user-owned provider credentials. Never expose encrypted_api_key or encryption_iv through a client API.';
