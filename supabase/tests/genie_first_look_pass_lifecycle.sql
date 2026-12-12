-- Rollback-only First Look Pass payment grant and refund lifecycle test.
begin;
do $$
declare
  v_user uuid:='e2f55e90-70e2-4e0f-8f7d-202612120007';
  v_user2 uuid:='e2f55e90-70e2-4e0f-8f7d-202612120008';
  v_order uuid; v_order2 uuid;
  v_grant jsonb; v_repeat jsonb; v_revoke jsonb; v_revoke_repeat jsonb; v_invalid_refund jsonb;
  v_status text;
begin
  insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values
  (v_user,'authenticated','authenticated','genie-pass-lifecycle-test-007@example.invalid','',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
  (v_user2,'authenticated','authenticated','genie-pass-lifecycle-test-008@example.invalid','',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,status,payment_provider,idempotency_key)
  values(v_user,'first_look_pass',500,'NGN','paid','test-provider','pass-lifecycle-order-1') returning id into v_order;
  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,currency,signature_valid,verified_at)
  values(v_order,v_user,'test-provider','pass-lifecycle-paid-1','first_look_pass_payment_succeeded','succeeded',500,'NGN',true,now());

  v_grant:=public.genie_grant_first_look_pass(v_order,60,100000,now()+interval '7 days');
  if coalesce((v_grant->>'granted')::boolean,false) is not true then raise exception 'Verified payment did not grant pass: %',v_grant; end if;
  v_repeat:=public.genie_grant_first_look_pass(v_order,60,100000,now()+interval '7 days');
  if coalesce((v_repeat->>'idempotent')::boolean,false) is not true then raise exception 'Grant retry not idempotent: %',v_repeat; end if;

  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,currency,signature_valid,verified_at)
  values(v_order,v_user,'test-provider','pass-lifecycle-refund-1','refund_succeeded','succeeded',500,'NGN',true,now());
  v_revoke:=public.genie_revoke_first_look_pass(v_order,'pass-lifecycle-refund-1');
  if coalesce((v_revoke->>'revoked')::boolean,false) is not true or coalesce((v_revoke->>'idempotent')::boolean,true) is not false then
    raise exception 'Verified full refund did not revoke pass: %',v_revoke;
  end if;
  v_revoke_repeat:=public.genie_revoke_first_look_pass(v_order,'pass-lifecycle-refund-1');
  if coalesce((v_revoke_repeat->>'revoked')::boolean,false) is not true or coalesce((v_revoke_repeat->>'idempotent')::boolean,false) is not true then
    raise exception 'Refund retry not idempotent: %',v_revoke_repeat;
  end if;
  select status into v_status from public.genie_first_look_pass_entitlements where payment_order_id=v_order;
  if v_status<>'revoked' then raise exception 'Refunded pass remains usable: %',v_status; end if;

  insert into public.genie_payment_orders(user_id,order_type,amount_minor,currency,status,payment_provider,idempotency_key)
  values(v_user2,'first_look_pass',500,'NGN','paid','test-provider','pass-lifecycle-order-2') returning id into v_order2;
  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,currency,signature_valid,verified_at)
  values(v_order2,v_user2,'test-provider','pass-lifecycle-paid-2','first_look_pass_payment_succeeded','succeeded',500,'NGN',true,now());
  v_grant:=public.genie_grant_first_look_pass(v_order2,60,100000,now()+interval '7 days');
  if coalesce((v_grant->>'granted')::boolean,false) is not true then raise exception 'Second user pass grant failed: %',v_grant; end if;
  insert into public.genie_payment_events(order_id,user_id,payment_provider,provider_event_id,event_type,event_status,amount_minor,currency,signature_valid,verified_at)
  values(v_order2,v_user2,'test-provider','pass-lifecycle-bad-refund-2','refund_succeeded','succeeded',200,'NGN',false,now());
  v_invalid_refund:=public.genie_revoke_first_look_pass(v_order2,'pass-lifecycle-bad-refund-2');
  if coalesce((v_invalid_refund->>'revoked')::boolean,true) is not false then raise exception 'Unverified/partial refund revoked pass: %',v_invalid_refund; end if;
  select status into v_status from public.genie_first_look_pass_entitlements where payment_order_id=v_order2;
  if v_status<>'active' then raise exception 'Pass was revoked without verified full refund: %',v_status; end if;

  if has_function_privilege('anon','public.genie_grant_first_look_pass(uuid,integer,bigint,timestamptz)','EXECUTE')
     or has_function_privilege('authenticated','public.genie_grant_first_look_pass(uuid,integer,bigint,timestamptz)','EXECUTE')
     or has_function_privilege('anon','public.genie_revoke_first_look_pass(uuid,text)','EXECUTE')
     or has_function_privilege('authenticated','public.genie_revoke_first_look_pass(uuid,text)','EXECUTE') then
    raise exception 'Client role can execute pass grant/revoke functions.';
  end if;
end $$;
rollback;
