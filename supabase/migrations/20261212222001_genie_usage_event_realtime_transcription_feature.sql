alter table public.genie_ai_usage_events
  drop constraint if exists genie_ai_usage_events_feature_check;
alter table public.genie_ai_usage_events
  add constraint genie_ai_usage_events_feature_check
  check (feature = any (array['text','image_generation','web_search','realtime_voice','realtime_camera','realtime_transcription']::text[]));
