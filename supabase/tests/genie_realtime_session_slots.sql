-- Rollback-only integration test for atomic Realtime session slots.
begin;
do $$
declare
  v_user uuid := 'e2f55e90-70e2-4e0f-8f7d-202612120004';
  v_first jsonb;
  v_second jsonb;
  v_third jsonb;
  v_fourth jsonb;
  v_fifth jsonb;
  v_slot_id uuid;
  v_cleaned integer;
  v_status text;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-realtime-slot-test-20261212-004@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  v_first := public.genie_reserve_realtime_session_slot(v_user,'realtime_camera',1,86400,600);
  if coalesce((v_first->>'allowed')::boolean,false) is not true then raise exception 'First session slot was denied: %',v_first; end if;
  v_slot_id := (v_first->>'session_record_id')::uuid;

  v_second := public.genie_reserve_realtime_session_slot(v_user,'realtime_voice',1,86400,600);
  if coalesce((v_second->>'allowed')::boolean,true) is not false then raise exception 'Second session limit did not deny: %',v_second; end if;

  update public.genie_realtime_sessions set status='setup_failed',finalization_status='unconfirmed',closed_at=now()
  where id=v_slot_id;
  v_third := public.genie_reserve_realtime_session_slot(v_user,'realtime_voice',1,86400,600);
  if coalesce((v_third->>'allowed')::boolean,false) is not true then raise exception 'Failed setup did not release the slot: %',v_third; end if;

  update public.genie_realtime_sessions set created_at=now()-interval '11 minutes'
  where id=(v_third->>'session_record_id')::uuid;
  v_cleaned := public.genie_cleanup_expired_realtime_sessions(200);
  select status into v_status from public.genie_realtime_sessions where id=(v_third->>'session_record_id')::uuid;
  if v_cleaned<>1 or v_status<>'setup_failed' then raise exception 'Expired slot cleanup failed: cleaned %, status %',v_cleaned,v_status; end if;

  v_fourth := public.genie_reserve_realtime_session_slot(v_user,'realtime_voice',2,86400,600);
  update public.genie_realtime_sessions
    set provider_call_id='rtc_test_slot_expired_20261212004',created_at=now()-interval '11 minutes'
    where id=(v_fourth->>'session_record_id')::uuid;
  v_cleaned := public.genie_cleanup_expired_realtime_sessions(200);
  select status into v_status from public.genie_realtime_sessions where id=(v_fourth->>'session_record_id')::uuid;
  if v_cleaned<>1 or v_status<>'monitor_failed' then raise exception 'Stale provider call cleanup failed: cleaned %, status %',v_cleaned,v_status; end if;

  v_fifth := public.genie_reserve_realtime_session_slot(v_user,'realtime_camera',3,86400,600);
  update public.genie_realtime_sessions
    set provider_session_id='sess_test_slot_expired_20261212004',created_at=now()-interval '11 minutes'
    where id=(v_fifth->>'session_record_id')::uuid;
  v_cleaned := public.genie_cleanup_expired_realtime_sessions(200);
  select status into v_status from public.genie_realtime_sessions where id=(v_fifth->>'session_record_id')::uuid;
  if v_cleaned<>1 or v_status<>'unverified' then raise exception 'Stale client-secret cleanup failed: cleaned %, status %',v_cleaned,v_status; end if;

  if has_function_privilege('anon','public.genie_reserve_realtime_session_slot(uuid,text,integer,integer,integer)','EXECUTE')
     or has_function_privilege('authenticated','public.genie_reserve_realtime_session_slot(uuid,text,integer,integer,integer)','EXECUTE') then
    raise exception 'Client role can execute the private Realtime slot reservation function.';
  end if;
  if not has_function_privilege('service_role','public.genie_reserve_realtime_session_slot(uuid,text,integer,integer,integer)','EXECUTE') then
    raise exception 'Service role cannot execute the Realtime slot reservation function.';
  end if;
end $$;
rollback;
