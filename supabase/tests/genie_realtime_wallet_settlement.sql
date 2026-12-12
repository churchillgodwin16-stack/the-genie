-- Rollback-only test for Realtime session wallet reservation and confirmed settlement.
begin;
do $$
declare
  v_user uuid:='e2f55e90-70e2-4e0f-8f7d-202612120009';
  v_slot jsonb; v_wallet jsonb; v_settle jsonb;
  v_session uuid; v_reservation uuid;
  v_balance bigint; v_spend bigint; v_reserved bigint;
  v_status text; v_linked_reservation uuid;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-realtime-wallet-test-009@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  update public.genie_billing_plans set is_active=true,daily_ai_cost_cap_micro_usd=10000000,monthly_ai_cost_cap_micro_usd=50000000 where plan_code='free' and plan_version=1;
  update public.genie_company_ai_budget set free_user_monthly_cap_micro_usd=10000000,
    free_user_monthly_spend_micro_usd=0,free_user_monthly_reserved_micro_usd=0,
    period_start=date_trunc('month',now()),emergency_stop=false where singleton_id=1;

  perform public.genie_grant_wallet_credit(v_user,'included','promotion',1000000,
    now()+interval '30 days','realtime-wallet-credit-20261212-009','Realtime reservation test lot');

  v_slot:=public.genie_reserve_realtime_session_slot(v_user,'realtime_voice',6,86400,600);
  if coalesce((v_slot->>'allowed')::boolean,false) is not true then raise exception 'Realtime slot reservation failed: %',v_slot; end if;
  v_session:=(v_slot->>'session_record_id')::uuid;

  v_wallet:=public.genie_reserve_ai_usage(v_user,'realtime-session:'||v_session::text,'realtime_voice',100000,900);
  if coalesce((v_wallet->>'allowed')::boolean,false) is not true then raise exception 'Realtime wallet reservation failed: %',v_wallet; end if;
  v_reservation:=(v_wallet->>'reservation_id')::uuid;

  update public.genie_realtime_sessions set reservation_id=v_reservation where id=v_session and user_id=v_user;
  if not found then raise exception 'Realtime session did not retain its wallet reservation link.'; end if;

  insert into public.genie_ai_usage_events(user_id,reservation_id,feature,model,input_tokens,output_tokens,audio_seconds,image_frames,
    estimated_cost_usd,raw_usage,provider_event_id,accounting_source,billing_status,pricing_version,provider_request_id,actual_cost_micro_usd)
  values(v_user,v_reservation,'realtime_voice','gpt-realtime-2.1-mini',1000,500,60,0,0.05,
    '{"event":"response.done","usage":{"total_tokens":1500}}'::jsonb,'resp-realtime-wallet-test-009',
    'provider_sideband','confirmed','2026-12-12-v1','resp-realtime-wallet-test-009',50000);

  v_settle:=public.genie_settle_ai_usage(v_reservation,50000,'rtc_realtime_wallet_test_009','sess_realtime_wallet_test_009','confirmed');
  if coalesce((v_settle->>'settled')::boolean,false) is not true then raise exception 'Realtime wallet settlement failed: %',v_settle; end if;

  select status,settled_cost_micro_usd into v_status,v_balance from public.genie_ai_usage_reservations where id=v_reservation;
  if v_status<>'settled' or v_balance<>50000 then raise exception 'Realtime reservation settlement state mismatch.'; end if;
  select included_balance_micro_usd into v_balance from public.genie_wallet_accounts where user_id=v_user;
  if v_balance<>950000 then raise exception 'Realtime wallet refund mismatch: %',v_balance; end if;
  select reservation_id into v_linked_reservation from public.genie_realtime_sessions where id=v_session;
  if v_linked_reservation<>v_reservation then raise exception 'Realtime session reservation link mismatch.'; end if;
  select free_user_monthly_spend_micro_usd,free_user_monthly_reserved_micro_usd
    into v_spend,v_reserved from public.genie_company_ai_budget where singleton_id=1;
  if v_spend<>50000 or v_reserved<>0 then raise exception 'Realtime free budget settlement mismatch: %, %',v_spend,v_reserved; end if;

  delete from auth.users where id=v_user;
end $$;
rollback;
