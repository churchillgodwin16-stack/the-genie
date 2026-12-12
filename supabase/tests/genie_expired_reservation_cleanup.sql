-- Rollback-only test for abandoned reservation cleanup.
-- Run in Supabase SQL Editor. No test account or wallet activity persists.
begin;
do $$
declare
  v_user uuid := 'e2f55e90-70e2-4e0f-8f7d-202612120004';
  v_grant jsonb;
  v_reserve jsonb;
  v_cleanup jsonb;
  v_id uuid;
  v_balance bigint;
  v_status text;
  v_company_reserved bigint;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-expiry-test-4-20261212@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  update public.genie_billing_plans set is_active=true,daily_ai_cost_cap_micro_usd=10000000,monthly_ai_cost_cap_micro_usd=50000000 where plan_code='free' and plan_version=1;
  update public.genie_company_ai_budget set free_user_monthly_cap_micro_usd=10000000,
    free_user_monthly_spend_micro_usd=0,free_user_monthly_reserved_micro_usd=0,
    period_start=date_trunc('month',now()),emergency_stop=false where singleton_id=1;

  v_grant:=public.genie_grant_wallet_credit(v_user,'included','promotion',1000000,
    now()+interval '30 days','expiry-cleanup-credit-20261212-004','expiry cleanup test');
  v_reserve:=public.genie_reserve_ai_usage(v_user,'expiry-cleanup-reserve-20261212-004','text',200000);
  if coalesce((v_reserve->>'allowed')::boolean,false) is not true then raise exception 'reserve failed: %',v_reserve; end if;
  v_id:=(v_reserve->>'reservation_id')::uuid;

  update public.genie_ai_usage_reservations set expires_at=now()-interval '1 minute' where id=v_id;
  v_cleanup:=public.genie_cleanup_expired_ai_reservations(200);
  select included_balance_micro_usd into v_balance from public.genie_wallet_accounts where user_id=v_user;
  select status into v_status from public.genie_ai_usage_reservations where id=v_id;
  select free_user_monthly_reserved_micro_usd into v_company_reserved from public.genie_company_ai_budget where singleton_id=1;

  if v_balance<>1000000 then raise exception 'wallet refund failed: %',v_balance; end if;
  if v_status<>'expired' then raise exception 'reservation status not expired: %',v_status; end if;
  if v_company_reserved<>0 then raise exception 'company hold not released: %',v_company_reserved; end if;
  if coalesce((v_cleanup->>'cleaned')::integer,0)<>1 then raise exception 'cleanup count mismatch: %',v_cleanup; end if;
  delete from auth.users where id=v_user;
end $$;
rollback;
