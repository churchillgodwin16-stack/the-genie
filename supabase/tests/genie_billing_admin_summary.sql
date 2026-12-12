-- Rollback-only test for the service-role financial summary.
begin;
do $$
declare
  v_user uuid := 'e2f55e90-70e2-4e0f-8f7d-202612120006';
  v_order uuid;
  v_summary jsonb;
  v_slot jsonb;
  v_session uuid;
  v_pass_grant jsonb;
  v_from timestamptz := now()-interval '5 minutes';
  v_to timestamptz := now()+interval '5 minutes';
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-admin-summary-test-20261212-006@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());
  v_slot:=public.genie_reserve_realtime_session_slot(v_user,'realtime_voice',6,86400,600);
  if coalesce((v_slot->>'allowed')::boolean,false) is not true then raise exception 'Test Realtime slot could not be created: %',v_slot; end if;
  v_session:=(v_slot->>'session_record_id')::uuid;
  update public.genie_realtime_sessions set status='unverified',finalization_status='unconfirmed' where id=v_session;

  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status,payment_provider)
  values(v_user,'first_look_pass',10000,'NGN','admin-summary-order-test-20261212','paid','test-provider')
  returning id into v_order;

  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,
    amount_minor,fee_minor,tax_minor,net_minor,currency,signature_valid,verified_at)
  values
    (v_order,v_user,'test-provider','evt-admin-pay-20261212','first_look_pass_payment_succeeded','succeeded',10000,300,100,9600,'NGN',true,now()),
    (v_order,v_user,'test-provider','evt-admin-refund-20261212','refund_succeeded','succeeded',2000,0,0,2000,'NGN',true,now()),
    (v_order,v_user,'test-provider','evt-admin-chargeback-20261212','chargeback_debited','succeeded',500,50,0,450,'NGN',true,now());
  v_pass_grant:=public.genie_grant_first_look_pass(v_order,120,100000,now()+interval '1 day');
  if coalesce((v_pass_grant->>'granted')::boolean,false) is not true then raise exception 'Pass entitlement grant failed in report test: %',v_pass_grant; end if;

  insert into public.genie_ai_usage_events(user_id,feature,model,input_tokens,output_tokens,audio_seconds,image_frames,
    estimated_cost_usd,raw_usage,provider_event_id,accounting_source,billing_status,pricing_version,provider_request_id,actual_cost_micro_usd)
  values(v_user,'text','gpt-6.1-terra',1000,100,0,0,0.5,'{}'::jsonb,'evt-admin-ai-20261212',
    'provider_sideband','confirmed','2026-12-12-v1','evt-admin-ai-20261212',500000);
  insert into public.genie_ai_usage_events(user_id,feature,model,input_tokens,output_tokens,audio_seconds,image_frames,
    estimated_cost_usd,raw_usage,provider_event_id,accounting_source,billing_status)
  values(v_user,'realtime_voice','gpt-realtime-2.1-mini',0,0,0,0,null,'{"event":"session_start"}'::jsonb,
    'evt-admin-session-start-20261212','legacy','unverified');
  insert into public.genie_ai_usage_events(user_id,feature,model,input_tokens,output_tokens,audio_seconds,image_frames,
    estimated_cost_usd,raw_usage,provider_event_id,accounting_source,billing_status)
  values(v_user,'realtime_voice','gpt-realtime-2.1-mini',0,0,0,0,99,
    '{"client_reported":true}'::jsonb,'evt-admin-client-report-20261212','client_reported','unverified');

  v_summary := public.genie_billing_admin_summary(v_from,v_to);
  if (v_summary->'verified_payment_revenue_by_currency'->0->>'gross_payments_minor')::bigint <> 10000 then
    raise exception 'Gross payment total mismatch: %',v_summary;
  end if;
  if (v_summary->'verified_payment_revenue_by_currency'->0->>'refunds_minor')::bigint <> 2000 then
    raise exception 'Refund total mismatch: %',v_summary;
  end if;
  if (v_summary->'verified_payment_revenue_by_currency'->0->>'chargebacks_minor')::bigint <> 500 then
    raise exception 'Chargeback total mismatch: %',v_summary;
  end if;
  if (v_summary->'verified_payment_revenue_by_currency'->0->>'net_collected_minor')::bigint <> 7500 then
    raise exception 'Net collected calculation mismatch: %',v_summary;
  end if;
  if (v_summary->'verified_payment_revenue_by_currency'->0->>'net_after_fees_and_tax_minor')::bigint <> 7050 then
    raise exception 'Net after fees and tax calculation mismatch: %',v_summary;
  end if;
  if (v_summary->'ai_cost_usd'->>'actual')::numeric <> 0.5 then
    raise exception 'Actual AI cost mismatch: %',v_summary;
  end if;
  if (v_summary->'ai_cost_by_model'->0->>'model') <> 'gpt-6.1-terra' then
    raise exception 'Model-level cost breakdown missing: %',v_summary;
  end if;
  if (v_summary->'top_users_by_ai_cost'->0->>'user_id') <> v_user::text then
    raise exception 'Top user cost breakdown missing: %',v_summary;
  end if;
  if (v_summary->'ai_cost_usd'->>'unknown_usage_events')::bigint <> 1 then
    raise exception 'Client-reported usage was not isolated as unverified: %',v_summary;
  end if;
  if (v_summary->'ai_cost_usd'->>'estimated_from_provider_usage')::numeric <> 0 then
    raise exception 'Unverified client estimate leaked into trusted provider cost: %',v_summary;
  end if;
  if (v_summary->'top_users_by_ai_cost'->0->>'events')::bigint <> 1 then
    raise exception 'Session-start telemetry was counted as a billable event: %',v_summary;
  end if;
  if (v_summary->'realtime_session_health'->>'unconfirmed_closed_sessions')::bigint <> 1 then
    raise exception 'Unconfirmed Realtime session health was not reported: %',v_summary;
  end if;
  if (v_summary->'first_look_pass_performance'->>'granted')::bigint <> 1 then
    raise exception 'First Look Pass entitlement count missing: %',v_summary;
  end if;
  if (v_summary->'first_look_pass_performance'->>'active')::bigint <> 1 then
    raise exception 'Active First Look Pass count missing: %',v_summary;
  end if;
  if (v_summary->'first_look_pass_revenue_by_currency'->0->>'gross_payments_minor')::bigint <> 10000 then
    raise exception 'First Look Pass revenue mismatch: %',v_summary;
  end if;
  if (v_summary->'first_look_pass_revenue_by_currency'->0->>'net_after_fees_and_tax_minor')::bigint <> 7050 then
    raise exception 'First Look Pass net revenue mismatch: %',v_summary;
  end if;
  if jsonb_array_length(v_summary->'plan_spend_caps') < 3
     or not (v_summary->'plan_spend_caps' @> '[{"plan_code":"free","daily_ai_cost_cap_micro_usd":null,"monthly_ai_cost_cap_micro_usd":null}]'::jsonb) then
    raise exception 'Plan spend-cap configuration is missing from admin report: %',v_summary;
  end if;
  if (v_summary->'billing_controls'->>'wallet_enforcement_enabled')::boolean is distinct from false
     or v_summary->'billing_controls'->>'realtime_reservation_cap_micro_usd' is not null then
    raise exception 'Billing safety controls are missing or incorrectly reported: %',v_summary;
  end if;
  if has_function_privilege('anon','public.genie_billing_admin_summary(timestamptz,timestamptz)','EXECUTE')
     or has_function_privilege('authenticated','public.genie_billing_admin_summary(timestamptz,timestamptz)','EXECUTE') then
    raise exception 'Client role can execute the financial summary function.';
  end if;
  if not has_function_privilege('service_role','public.genie_billing_admin_summary(timestamptz,timestamptz)','EXECUTE') then
    raise exception 'Service role cannot execute the financial summary function.';
  end if;
end $$;
rollback;
