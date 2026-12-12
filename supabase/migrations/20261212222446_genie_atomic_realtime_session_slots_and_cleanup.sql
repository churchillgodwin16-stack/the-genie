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
declare
  v_count integer;
  v_session_id uuid;
  v_nonce uuid;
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
  where s.user_id = p_user_id
    and s.created_at >= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds)
    and s.status <> 'setup_failed';

  if v_count >= p_max_sessions then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','realtime_daily_limit','used',v_count,'limit',p_max_sessions);
  end if;

  insert into public.genie_realtime_sessions (user_id,model,feature,status,max_duration_seconds)
  values (p_user_id,'gpt-realtime-2.1-mini',p_feature,'issued',p_max_duration_seconds)
  returning id,monitor_nonce into v_session_id,v_nonce;

  return pg_catalog.jsonb_build_object('allowed',true,'session_record_id',v_session_id,'monitor_nonce',v_nonce,
    'max_duration_seconds',p_max_duration_seconds,'remaining',greatest(0,p_max_sessions-v_count-1));
end;
$$;

revoke all on function public.genie_reserve_realtime_session_slot(uuid,text,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.genie_reserve_realtime_session_slot(uuid,text,integer,integer,integer) to service_role;

create or replace function public.genie_cleanup_expired_realtime_sessions(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_cleaned integer := 0;
begin
  if p_limit < 1 or p_limit > 1000 then raise exception 'Cleanup limit must be between 1 and 1000.'; end if;
  with expired as (
    select s.id,s.provider_session_id,s.provider_call_id
    from public.genie_realtime_sessions s
    where s.status='issued' and s.created_at < pg_catalog.now()-interval '10 minutes'
    order by s.created_at for update skip locked limit p_limit
  )
  update public.genie_realtime_sessions s
  set status=case when e.provider_call_id is not null then 'monitor_failed'
                  when e.provider_session_id is not null then 'unverified' else 'setup_failed' end,
      finalization_status='unconfirmed',closed_at=pg_catalog.now(),
      monitor_error=case when e.provider_call_id is not null then 'Provider call was created but the sideband monitor did not attach within ten minutes.'
                         when e.provider_session_id is not null then 'Client secret session was issued but no trusted call registration was received.'
                         else 'Session slot expired before a provider call was created.' end
  from expired e where s.id=e.id;
  get diagnostics v_cleaned=row_count;
  return v_cleaned;
end;
$$;

revoke all on function public.genie_cleanup_expired_realtime_sessions(integer) from public,anon,authenticated;
grant execute on function public.genie_cleanup_expired_realtime_sessions(integer) to service_role;

create or replace function public.genie_run_scheduled_billing_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_wallet integer; v_realtime integer;
begin
  v_wallet:=public.genie_cleanup_expired_ai_reservations(200);
  v_realtime:=public.genie_cleanup_expired_realtime_sessions(200);
  return pg_catalog.jsonb_build_object('wallet_reservations_cleaned',v_wallet,'realtime_slots_cleaned',v_realtime);
end;
$$;
revoke all on function public.genie_run_scheduled_billing_cleanup() from public,anon,authenticated;
grant execute on function public.genie_run_scheduled_billing_cleanup() to service_role;
