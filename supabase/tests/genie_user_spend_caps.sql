-- Rollback-only tests for per-user daily and subscription-period AI spend ceilings.
begin;
do $$
declare
  v_user uuid:='e2f55e90-70e2-4e0f-8f7d-202612120011';
  v_first jsonb; v_daily_denied jsonb; v_monthly_denied jsonb; v_after_settle jsonb; v_settle jsonb; v_release jsonb;
  v_first_id uuid; v_second_id uuid;
  v_status text; v_settled bigint;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-spend-caps-test-011@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  update public.genie_billing_plans
  set is_active=true,daily_ai_cost_cap_micro_usd=150000,monthly_ai_cost_cap_micro_usd=300000
  where plan_code='free' and plan_version=1;
  update public.genie_company_ai_budget
  set free_user_monthly_cap_micro_usd=10000000,free_user_monthly_spend_micro_usd=0,
      free_user_monthly_reserved_micro_usd=0,period_start=date_trunc('month',now()),emergency_stop=false
  where singleton_id=1;

  perform public.genie_grant_wallet_credit(v_user,'included','promotion',1000000,
    now()+interval '30 days','genie-spend-cap-credit-011','Spend cap test credit');

  v_first:=public.genie_reserve_ai_usage(v_user,'spend-cap-first-20261212-011','text',100000,600);
  if coalesce((v_first->>'allowed')::boolean,false) is not true then raise exception 'Initial reservation denied: %',v_first; end if;
  v_first_id:=(v_first->>'reservation_id')::uuid;
  -- Simulate a hold opened before midnight but still active after the daily reset.
  update public.genie_ai_usage_reservations set created_at=now()-interval '1 day' where id=v_first_id;

  v_daily_denied:=public.genie_reserve_ai_usage(v_user,'spend-cap-daily-20261212-011','text',60000,600);
  if coalesce((v_daily_denied->>'allowed')::boolean,true) is not false
     or v_daily_denied->>'reason'<>'user_daily_ai_cap_reached' then
    raise exception 'Daily user cap did not deny excess committed spend: %',v_daily_denied;
  end if;

  update public.genie_billing_plans set daily_ai_cost_cap_micro_usd=300000,monthly_ai_cost_cap_micro_usd=150000
  where plan_code='free' and plan_version=1;
  v_monthly_denied:=public.genie_reserve_ai_usage(v_user,'spend-cap-monthly-20261212-011','text',60000,600);
  if coalesce((v_monthly_denied->>'allowed')::boolean,true) is not false
     or v_monthly_denied->>'reason'<>'user_monthly_ai_cap_reached' then
    raise exception 'Billing-period user cap did not deny excess committed spend: %',v_monthly_denied;
  end if;

  v_settle:=public.genie_settle_ai_usage(v_first_id,50000,'spend-cap-provider-event-011','spend-cap-provider-request-011','confirmed');
  if coalesce((v_settle->>'settled')::boolean,false) is not true then raise exception 'Initial reservation settlement failed: %',v_settle; end if;

  -- Settled usage is charged at actual cost, not the larger temporary reservation.
  update public.genie_billing_plans set daily_ai_cost_cap_micro_usd=150000,monthly_ai_cost_cap_micro_usd=110000
  where plan_code='free' and plan_version=1;
  v_after_settle:=public.genie_reserve_ai_usage(v_user,'spend-cap-after-settle-20261212-011','text',60000,600);
  if coalesce((v_after_settle->>'allowed')::boolean,false) is not true then
    raise exception 'Actual settled cost was not used for the next cap calculation: %',v_after_settle;
  end if;
  v_second_id:=(v_after_settle->>'reservation_id')::uuid;

  v_release:=public.genie_release_ai_reservation(v_second_id,'spend cap test complete');
  if coalesce((v_release->>'released')::boolean,false) is not true then raise exception 'Second reservation release failed: %',v_release; end if;

  select status,settled_cost_micro_usd into v_status,v_settled
  from public.genie_ai_usage_reservations where id=v_first_id;
  if v_status<>'settled' or v_settled<>50000 then raise exception 'Settled spend evidence mismatch.'; end if;

  delete from auth.users where id=v_user;
end $$;
rollback;
