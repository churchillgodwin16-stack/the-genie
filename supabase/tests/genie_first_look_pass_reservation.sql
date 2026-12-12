-- Rollback-only lifecycle test for a paid First Look Pass.
begin;
do $$
declare
  u1 uuid:='e2f55e90-70e2-4e0f-8f7d-202612120021';
  u2 uuid:='e2f55e90-70e2-4e0f-8f7d-202612120022';
  u3 uuid:='e2f55e90-70e2-4e0f-8f7d-202612120023';
  u4 uuid:='e2f55e90-70e2-4e0f-8f7d-202612120024';
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; e1 uuid; e2 uuid; e3 uuid;
  slot1 jsonb; slot2 jsonb; r1 jsonb; r2 jsonb; settled jsonb; released jsonb; revoked jsonb; denied jsonb;
  session1 uuid; session2 uuid; res1 uuid; res2 uuid; ent1 uuid; ent2 uuid; ent3 uuid;
  st text; used smallint; linked uuid; wallet_count bigint; ledger_blocked boolean:=false; partial_status text;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values
    (u1,'authenticated','authenticated','genie-first-pass-settle-021@example.invalid','',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
    (u2,'authenticated','authenticated','genie-first-pass-release-022@example.invalid','',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
    (u3,'authenticated','authenticated','genie-first-pass-revoke-023@example.invalid','',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
    (u4,'authenticated','authenticated','genie-first-pass-partial-refund-024@example.invalid','',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status,payment_provider)
  values(u1,'first_look_pass',1000,'NGN','first-pass-order-021','paid','test-provider') returning id into o1;
  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status,payment_provider)
  values(u2,'first_look_pass',1000,'NGN','first-pass-order-022','paid','test-provider') returning id into o2;
  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status,payment_provider)
  values(u3,'first_look_pass',1000,'NGN','first-pass-order-023','paid','test-provider') returning id into o3;
  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status,payment_provider)
  values(u4,'first_look_pass',1000,'NGN','first-pass-order-024','paid','test-provider') returning id into o4;

  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,fee_minor,tax_minor,net_minor,currency,signature_valid,verified_at)
  values
    (o1,u1,'test-provider','evt-first-pass-paid-021','first_look_pass_payment_succeeded','succeeded',1000,20,2,978,'NGN',true,now()),
    (o2,u2,'test-provider','evt-first-pass-paid-022','first_look_pass_payment_succeeded','succeeded',1000,20,2,978,'NGN',true,now()),
    (o3,u3,'test-provider','evt-first-pass-paid-023','first_look_pass_payment_succeeded','succeeded',1000,20,2,978,'NGN',true,now());
  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,fee_minor,tax_minor,net_minor,currency,signature_valid,verified_at)
  values(o4,u4,'test-provider','evt-first-pass-paid-024','first_look_pass_payment_succeeded','succeeded',1000,20,2,978,'NGN',true,now());

  perform public.genie_grant_first_look_pass(o1,120,100000,now()+interval '1 day');
  perform public.genie_grant_first_look_pass(o2,120,100000,now()+interval '1 day');
  perform public.genie_grant_first_look_pass(o3,120,100000,now()+interval '1 day');
  perform public.genie_grant_first_look_pass(o4,120,100000,now()+interval '1 day');
  select id into ent1 from public.genie_first_look_pass_entitlements where payment_order_id=o1;
  select id into ent2 from public.genie_first_look_pass_entitlements where payment_order_id=o2;
  select id into ent3 from public.genie_first_look_pass_entitlements where payment_order_id=o3;

  update public.genie_billing_controls set wallet_enforcement_enabled=true,
    realtime_reservation_cap_micro_usd=50000,realtime_reservation_ttl_seconds=900,realtime_max_duration_seconds=600
  where singleton_id=1;
  update public.genie_company_ai_budget set emergency_stop=false where singleton_id=1;

  slot1:=public.genie_reserve_realtime_session_slot(u1,'realtime_camera',6,86400,600);
  if coalesce((slot1->>'allowed')::boolean,false) is not true then raise exception 'Pass user 1 session slot failed: %',slot1; end if;
  session1:=(slot1->>'session_record_id')::uuid;
  r1:=public.genie_reserve_first_look_pass_usage(u1,'first-pass-reserve-021','realtime_camera',900);
  if coalesce((r1->>'allowed')::boolean,false) is not true then raise exception 'Pass reserve failed: %',r1; end if;
  res1:=(r1->>'reservation_id')::uuid;
  if (r1->>'reserved_micro_usd')::bigint<>50000 or (r1->>'max_duration_seconds')::integer<>120 then
    raise exception 'Pass ceiling/duration was not enforced: %',r1;
  end if;
  update public.genie_realtime_sessions set reservation_id=res1,max_duration_seconds=120 where id=session1;
  select sessions_used into used from public.genie_first_look_pass_entitlements where id=ent1;
  if used<>1 then raise exception 'Pass session use was not reserved.'; end if;

  r2:=public.genie_reserve_first_look_pass_usage(u1,'first-pass-reserve-021','realtime_camera',900);
  if coalesce((r2->>'allowed')::boolean,false) is not true or coalesce((r2->>'duplicate')::boolean,false) is not true then
    raise exception 'Pass reservation retry was not idempotent: %',r2;
  end if;
  if (r2->>'reservation_id')::uuid<>res1 then raise exception 'Idempotent pass reservation changed ID.'; end if;

  insert into public.genie_ai_usage_events(user_id,reservation_id,feature,model,input_tokens,output_tokens,audio_seconds,image_frames,
    estimated_cost_usd,raw_usage,provider_event_id,accounting_source,billing_status,pricing_version,provider_request_id,actual_cost_micro_usd)
  values(u1,res1,'realtime_camera','gpt-realtime-2.1-mini',1000,500,30,1,0.03,
    '{"event":"response.done","usage":{"total_tokens":1500}}'::jsonb,'evt-first-pass-usage-021',
    'provider_sideband','confirmed','2026-12-12-v1','rtc-first-pass-021',30000);

  settled:=public.genie_settle_ai_usage(res1,30000,'rtc-first-pass-021','sess-first-pass-021','confirmed');
  if coalesce((settled->>'settled')::boolean,false) is not true or coalesce((settled->>'pass_session')::boolean,false) is not true then
    raise exception 'Pass settlement failed: %',settled;
  end if;
  select status,sessions_used into st,used from public.genie_first_look_pass_entitlements where id=ent1;
  if st<>'consumed' or used<>1 then raise exception 'Pass was not consumed after successful session.'; end if;
  select reservation_id into linked from public.genie_realtime_sessions where id=session1;
  if linked<>res1 then raise exception 'Realtime session is not linked to pass reservation.'; end if;
  select count(*) into wallet_count from public.genie_wallet_accounts where user_id=u1;
  if wallet_count<>0 then raise exception 'First Look Pass incorrectly created a wallet account.'; end if;
  begin
    update public.genie_first_look_pass_usage_ledger set metadata='{"tampered":true}'::jsonb
    where entitlement_id=ent1 and entry_type='grant';
  exception when others then
    ledger_blocked:=true;
  end;
  if not ledger_blocked then raise exception 'First Look Pass usage ledger allowed mutation.'; end if;

  slot2:=public.genie_reserve_realtime_session_slot(u2,'realtime_voice',6,86400,600);
  if coalesce((slot2->>'allowed')::boolean,false) is not true then raise exception 'Pass user 2 session slot failed: %',slot2; end if;
  session2:=(slot2->>'session_record_id')::uuid;
  r2:=public.genie_reserve_first_look_pass_usage(u2,'first-pass-reserve-022','realtime_voice',900);
  if coalesce((r2->>'allowed')::boolean,false) is not true then raise exception 'Second pass reserve failed: %',r2; end if;
  res2:=(r2->>'reservation_id')::uuid;
  update public.genie_realtime_sessions set reservation_id=res2,max_duration_seconds=120 where id=session2;
  released:=public.genie_release_ai_reservation(res2,'setup_failed:provider_setup_failed');
  if coalesce((released->>'released')::boolean,false) is not true or coalesce((released->>'pass_session_restored')::boolean,false) is not true then
    raise exception 'Pass reservation release did not restore the session: %',released;
  end if;
  select status,sessions_used into st,used from public.genie_first_look_pass_entitlements where id=ent2;
  if st<>'active' or used<>0 then raise exception 'Pass session was not restored after setup failure.'; end if;

  -- An unverified session finalization after the call was delivered must not restore a consumed pass.
  slot2:=public.genie_reserve_realtime_session_slot(u2,'realtime_voice',6,86400,600);
  if coalesce((slot2->>'allowed')::boolean,false) is not true then raise exception 'Pass user 2 retry slot failed: %',slot2; end if;
  session2:=(slot2->>'session_record_id')::uuid;
  r2:=public.genie_reserve_first_look_pass_usage(u2,'first-pass-reserve-022-after-delivery','realtime_voice',900);
  if coalesce((r2->>'allowed')::boolean,false) is not true then raise exception 'Pass after-delivery reserve failed: %',r2; end if;
  res2:=(r2->>'reservation_id')::uuid;
  update public.genie_realtime_sessions set reservation_id=res2,max_duration_seconds=120 where id=session2;
  released:=public.genie_release_ai_reservation(res2,'realtime_finalization_unconfirmed:provider_closed');
  if coalesce((released->>'released')::boolean,false) is not true or coalesce((released->>'pass_session_restored')::boolean,true) is not false then
    raise exception 'An unverified delivered session incorrectly restored its First Look Pass: %',released;
  end if;
  select status,sessions_used into st,used from public.genie_first_look_pass_entitlements where id=ent2;
  if st<>'consumed' or used<>1 then raise exception 'Delivered but unverified session did not consume the pass allowance.'; end if;

  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,fee_minor,tax_minor,net_minor,currency,signature_valid,verified_at)
  values(o3,u3,'test-provider','evt-first-pass-refund-023','refund_succeeded','succeeded',1000,0,0,1000,'NGN',true,now());
  revoked:=public.genie_revoke_first_look_pass(o3,'evt-first-pass-refund-023');
  if coalesce((revoked->>'revoked')::boolean,false) is not true then raise exception 'Verified refund did not revoke pass: %',revoked; end if;
  denied:=public.genie_reserve_first_look_pass_usage(u3,'first-pass-reserve-023','realtime_camera',900);
  if coalesce((denied->>'allowed')::boolean,false) is true then raise exception 'Refunded pass still reserved a session.'; end if;
  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,fee_minor,tax_minor,net_minor,currency,signature_valid,verified_at)
  values(o4,u4,'test-provider','evt-first-pass-partial-refund-024','refund_succeeded','succeeded',400,0,0,400,'NGN',true,now());
  revoked:=public.genie_revoke_first_look_pass(o4,'evt-first-pass-partial-refund-024');
  if coalesce((revoked->>'revoked')::boolean,false) is not true then raise exception 'Verified partial refund did not revoke pass: %',revoked; end if;
  select status into partial_status from public.genie_payment_orders where id=o4;
  if partial_status<>'partially_refunded' then raise exception 'Partial refund did not update payment order status: %',partial_status; end if;
  denied:=public.genie_reserve_first_look_pass_usage(u4,'first-pass-reserve-024','realtime_camera',900);
  if coalesce((denied->>'allowed')::boolean,false) is true then raise exception 'Partially refunded pass still reserved a session.'; end if;

  if has_function_privilege('anon','public.genie_reserve_first_look_pass_usage(uuid,text,text,integer)','EXECUTE')
     or has_function_privilege('authenticated','public.genie_reserve_first_look_pass_usage(uuid,text,text,integer)','EXECUTE') then
    raise exception 'Client role can execute First Look Pass reservation.';
  end if;
  if not has_function_privilege('service_role','public.genie_reserve_first_look_pass_usage(uuid,text,text,integer)','EXECUTE') then
    raise exception 'Service role cannot execute First Look Pass reservation.';
  end if;

  delete from auth.users where id in (u1,u2,u3,u4);
end $$;
rollback;
