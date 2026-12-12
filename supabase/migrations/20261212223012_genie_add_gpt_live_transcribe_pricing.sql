insert into public.genie_ai_model_pricing (
  model,modality,pricing_version,input_usd_per_million,cached_input_usd_per_million,
  output_usd_per_million,per_call_usd,per_minute_usd,effective_from,effective_to,
  source_url,notes
) values (
  'gpt-live-transcribe','audio','2026-12-12-v1',null,null,null,null,0.017,
  date '2026-12-12',null,
  'https://developers.openai.com/api/docs/models/gpt-live-transcribe',
  'Prepared replacement for deprecated gpt-4o-mini-transcribe. Not active in Genie client until a controlled compatibility test is completed.'
)
on conflict (model,modality,pricing_version,effective_from) do nothing;
