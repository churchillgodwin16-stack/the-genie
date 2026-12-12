alter table public.genie_billing_controls
  add column if not exists realtime_transcription_model text not null default 'gpt-4o-mini-transcribe';
alter table public.genie_billing_controls
  drop constraint if exists genie_billing_controls_realtime_transcription_model_check;
alter table public.genie_billing_controls
  add constraint genie_billing_controls_realtime_transcription_model_check
  check (realtime_transcription_model in ('gpt-4o-mini-transcribe','gpt-live-transcribe'));

alter table public.genie_realtime_sessions
  add column if not exists transcription_model text not null default 'gpt-4o-mini-transcribe';
alter table public.genie_realtime_sessions
  drop constraint if exists genie_realtime_sessions_transcription_model_check;
alter table public.genie_realtime_sessions
  add constraint genie_realtime_sessions_transcription_model_check
  check (transcription_model in ('gpt-4o-mini-transcribe','gpt-live-transcribe'));
