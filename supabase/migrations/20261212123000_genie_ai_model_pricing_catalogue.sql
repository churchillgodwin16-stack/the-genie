create table if not exists public.genie_ai_model_pricing (
  id uuid primary key default gen_random_uuid(),
  model text not null,
  modality text not null,
  pricing_version text not null,
  input_usd_per_million numeric(18,8),
  cached_input_usd_per_million numeric(18,8),
  output_usd_per_million numeric(18,8),
  per_call_usd numeric(18,8),
  per_minute_usd numeric(18,8),
  effective_from date not null,
  effective_to date,
  source_url text not null,
  notes text,
  created_at timestamptz not null default now(),
  constraint genie_ai_model_pricing_valid_window check (effective_to is null or effective_to >= effective_from),
  constraint genie_ai_model_pricing_unique_version unique (model, modality, pricing_version, effective_from)
);

alter table public.genie_ai_model_pricing enable row level security;
revoke all on table public.genie_ai_model_pricing from anon, authenticated;
grant all on table public.genie_ai_model_pricing to service_role;

insert into public.genie_ai_model_pricing
(model, modality, pricing_version, input_usd_per_million, cached_input_usd_per_million, output_usd_per_million, per_call_usd, per_minute_usd, effective_from, source_url, notes)
values
('gpt-6.1-terra','text','2026-12-12-v1',1.00000000,0.05000000,5.00000000,null,null,'2026-12-12','https://developers.openai.com/api/docs/models/gpt-6.1-terra','Standard Responses API text model rates.'),
('gpt-realtime-2.1-mini','audio','2026-12-12-v1',10.00000000,0.30000000,20.00000000,null,null,'2026-12-12','https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini','Standard Realtime audio modality rates.'),
('gpt-realtime-2.1-mini','text','2026-12-12-v1',0.60000000,0.06000000,2.40000000,null,null,'2026-12-12','https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini','Standard Realtime text modality rates.'),
('gpt-realtime-2.1-mini','image','2026-12-12-v1',0.80000000,0.08000000,null,null,null,'2026-12-12','https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini','Standard Realtime image input rates.'),
('gpt-4o-mini-transcribe','audio','2026-12-12-v1',1.25000000,null,5.00000000,null,0.00300000,'2026-12-12','https://developers.openai.com/api/docs/pricing','Existing Realtime auxiliary transcription model; deprecated with shutdown scheduled 2027-02-26.'),
('gpt-image-2.6-sunburst','image','2026-12-12-v1',8.00000000,2.00000000,30.00000000,null,null,'2026-12-12','https://developers.openai.com/api/docs/pricing','Standard image-generation image-token rates.'),
('gpt-image-2.6-sunburst','text','2026-12-12-v1',5.00000000,1.25000000,null,null,null,'2026-12-12','https://developers.openai.com/api/docs/pricing','Standard image-generation text input rates.'),
('web_search_tool','call','2026-12-12-v1',null,null,null,0.01000000,null,'2026-12-12','https://developers.openai.com/api/docs/pricing','Standard web search tool charge per billable call; search-content tokens are separately charged to the Responses model.')
on conflict (model, modality, pricing_version, effective_from) do nothing;

comment on table public.genie_ai_model_pricing is
  'Versioned server-only OpenAI pricing catalogue used to explain and reconcile Genie AI usage estimates.';
