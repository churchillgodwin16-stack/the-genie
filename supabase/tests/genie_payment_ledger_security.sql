-- Rollback-only tests for private payment order and append-only payment event ledger.
begin;
do $$
declare
  v_user uuid := 'e2f55e90-70e2-4e0f-8f7d-202612120005';
  v_order uuid;
  v_event uuid;
  v_topup_order uuid;
  v_blocked boolean;
  v_rls boolean;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values(v_user,'authenticated','authenticated','genie-payment-ledger-test-20261212-005@example.invalid','',now(),
    '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status)
  values(v_user,'first_look_pass',100,'NGN','test-first-look-pass-20261212','created')
  returning id into v_order;

  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,
    amount_minor,fee_minor,tax_minor,net_minor,currency,signature_valid,verified_at,payload_digest)
  values(v_order,v_user,'test-provider','evt-genie-test-20261212-005','payment.succeeded','succeeded',
    100,2,1,97,'NGN',true,now(),repeat('a',64))
  returning id into v_event;

  v_blocked := false;
  begin
    update public.genie_payment_events set event_status='tampered' where id=v_event;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Payment event update was not blocked.'; end if;

  v_blocked := false;
  begin
    delete from public.genie_payment_events where id=v_event;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Payment event delete was not blocked.'; end if;

  v_blocked := false;
  begin
    insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,amount_minor,currency)
    values(v_order,v_user,'test-provider','evt-genie-test-20261212-005','payment.succeeded',100,'NGN');
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Duplicate provider event ID was accepted.'; end if;

  v_blocked := false;
  begin
    insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key)
    values(v_user,'first_look_pass',100,'NGN','test-first-look-pass-20261212');
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Duplicate payment order idempotency key was accepted.'; end if;

  v_blocked := false;
  begin
    insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status)
    values(v_user,'first_look_pass',100,'NGN','test-first-look-pass-second-order','pending');
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'A second active First Look Pass order was accepted for the same account.'; end if;

  insert into public.genie_first_look_pass_entitlements(user_id,payment_order_id,expires_at)
  values(v_user,v_order,now()+interval '30 days');
  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,idempotency_key,status)
  values(v_user,'topup',500,'NGN','test-topup-after-pass','paid') returning id into v_topup_order;
  v_blocked := false;
  begin
    insert into public.genie_first_look_pass_entitlements(user_id,payment_order_id,expires_at)
    values(v_user,v_topup_order,now()+interval '30 days');
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'A second First Look Pass entitlement was granted to the same account.'; end if;

  select c.relrowsecurity into v_rls from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='genie_payment_events';
  if v_rls is distinct from true then raise exception 'Payment event RLS is not enabled.'; end if;
  if has_table_privilege('anon','public.genie_payment_events','SELECT')
     or has_table_privilege('authenticated','public.genie_payment_events','SELECT')
     or has_table_privilege('anon','public.genie_payment_orders','INSERT')
     or has_table_privilege('authenticated','public.genie_payment_orders','INSERT') then
    raise exception 'Client role has direct payment table access.';
  end if;
  if not has_table_privilege('service_role','public.genie_payment_events','INSERT')
     or not has_table_privilege('service_role','public.genie_payment_orders','INSERT')
     or not has_table_privilege('service_role','public.genie_first_look_pass_entitlements','INSERT') then
    raise exception 'Service role lacks payment/entitlement table access.';
  end if;
  if has_table_privilege('anon','public.genie_first_look_pass_entitlements','SELECT')
     or has_table_privilege('authenticated','public.genie_first_look_pass_entitlements','SELECT') then
    raise exception 'Client role can read First Look Pass entitlements.';
  end if;
end $$;
rollback;
