-- Run in Supabase SQL Editor. The transaction is rolled back and creates no lasting test account or wallet activity.
begin;
do $$
declare
  v_user uuid := 'e2f55e90-70e2-4e0f-8f7d-202612120003';
  v_grant jsonb;
  v_reserve jsonb;
  v_settle jsonb;
  v_duplicate jsonb;
  v_release_reserve jsonb;
  v_release jsonb;
  v_balance bigint;
  v_spend bigint;
  v_reserved bigint;
  v_expired bigint;
  v_immutable_blocked boolean := false;
  v_reservation uuid;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-billing-test-3-20261212@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  update public.genie_billing_plans set is_active=true,daily_ai_cost_cap_micro_usd=10000000,monthly_ai_cost_cap_micro_usd=50000000 where plan_code='free' and plan_version=1;
  update public.genie_company_ai_budget set free_user_monthly_cap_micro_usd=10000000,
    free_user_monthly_spend_micro_usd=0,free_user_monthly_reserved_micro_usd=0,
    period_start=date_trunc('month',now()),emergency_stop=false where singleton_id=1;

  v_grant:=public.genie_grant_wallet_credit(v_user,'included','promotion',100000,
    now()-interval '1 hour','test-expired-credit-20261212-003','expired test lot');
  v_grant:=public.genie_grant_wallet_credit(v_user,'included','promotion',1000000,
    now()+interval '30 days','test-live-credit-20261212-003','live test lot');

  v_reserve:=public.genie_reserve_ai_usage(v_user,'test-reserve-20261212-003','text',200000,900);
  if coalesce((v_reserve->>'allowed')::boolean,false) is not true then raise exception 'reserve failed: %',v_reserve; end if;
  if extract(epoch from ((v_reserve->>'expires_at')::timestamptz-now())) not between 880 and 900 then
    raise exception 'custom reservation TTL was not applied: %',v_reserve;
  end if;
  v_reservation:=(v_reserve->>'reservation_id')::uuid;

  select included_balance_micro_usd into v_balance from public.genie_wallet_accounts where user_id=v_user;
  select remaining_micro_usd into v_expired from public.genie_wallet_lots where user_id=v_user and idempotency_key='test-expired-credit-20261212-003';
  if v_balance<>800000 or v_expired<>0 then raise exception 'expiry handling failed: balance %, expired lot %',v_balance,v_expired; end if;

  v_settle:=public.genie_settle_ai_usage(v_reservation,250000,'test-provider-event-003','test-provider-request-003','confirmed');
  if coalesce((v_settle->>'settled')::boolean,false) is not true or (v_settle->>'company_absorbed_micro_usd')::bigint<>50000 then
    raise exception 'settlement/overage test failed: %',v_settle;
  end if;
  v_duplicate:=public.genie_settle_ai_usage(v_reservation,250000,'test-provider-event-003','test-provider-request-003','confirmed');
  if coalesce((v_duplicate->>'duplicate')::boolean,false) is not true then raise exception 'settlement idempotency failed'; end if;

  select free_user_monthly_spend_micro_usd,free_user_monthly_reserved_micro_usd
  into v_spend,v_reserved from public.genie_company_ai_budget where singleton_id=1;
  if v_spend<>250000 or v_reserved<>0 then raise exception 'company budget settlement failed: spend %, reserved %',v_spend,v_reserved; end if;

  v_release_reserve:=public.genie_reserve_ai_usage(v_user,'test-release-20261212-003','text',100000);
  if coalesce((v_release_reserve->>'allowed')::boolean,false) is not true then raise exception 'release reserve failed'; end if;
  v_release:=public.genie_release_ai_reservation((v_release_reserve->>'reservation_id')::uuid,'test release');
  if coalesce((v_release->>'released')::boolean,false) is not true then raise exception 'release failed'; end if;

  select included_balance_micro_usd into v_balance from public.genie_wallet_accounts where user_id=v_user;
  if v_balance<>800000 then raise exception 'release did not restore wallet: %',v_balance; end if;

  begin
    update public.genie_wallet_ledger set metadata='{"tampered":true}'::jsonb where user_id=v_user;
  exception when others then v_immutable_blocked:=true;
  end;
  if not v_immutable_blocked then raise exception 'ledger immutability failed'; end if;

  delete from auth.users where id=v_user;
end $$;
rollback;
