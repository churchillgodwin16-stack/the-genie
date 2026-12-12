create or replace function public.genie_reserve_realtime_session_slot(
  p_user_id uuid,
  p_feature text,
  p_max_sessions integer default 6,
  p_window_seconds integer default 86400,
  p_max_duration_seconds integer default 600
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer; v_session_id uuid; v_nonce uuid;
begin
  if p_user_id is null
     or p_feature is null or p_feature not in ('realtime_voice','realtime_camera')
     or p_max_sessions is null or p_max_sessions < 1 or p_max_sessions > 20
     or p_window_seconds is null or p_window_seconds < 60 or p_window_seconds > 86400
     or p_max_duration_seconds is null or p_max_duration_seconds < 30 or p_max_duration_seconds > 3600 then
    raise exception 'Invalid Realtime session reservation parameters.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  select count(*)::integer into v_count
  from public.genie_realtime_sessions s
  where s.user_id=p_user_id
    and s.created_at >= pg_catalog.now()-pg_catalog.make_interval(secs=>p_window_seconds)
    and s.status <> 'setup_failed';
  if v_count>=p_max_sessions then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','realtime_daily_limit','used',v_count,'limit',p_max_sessions);
  end if;
  insert into public.genie_realtime_sessions(user_id,model,feature,status,max_duration_seconds)
  values(p_user_id,'gpt-realtime-2.1-mini',p_feature,'issued',p_max_duration_seconds)
  returning id,monitor_nonce into v_session_id,v_nonce;
  return pg_catalog.jsonb_build_object('allowed',true,'session_record_id',v_session_id,'monitor_nonce',v_nonce,
    'max_duration_seconds',p_max_duration_seconds,'remaining',greatest(0,p_max_sessions-v_count-1));
end;
$$;
