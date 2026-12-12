-- Replace wallet settlement/release with pass-aware branches and append pass grant/revocation audit events.

CREATE OR REPLACE FUNCTION public.genie_grant_first_look_pass(p_payment_order_id uuid, p_max_duration_seconds integer, p_max_cost_micro_usd bigint, p_expires_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid;
  v_order_amount bigint;
  v_order_currency char(3);
  v_order_status text;
  v_order_type text;
  v_order_provider text;
  v_existing_id uuid;
  v_event_count integer;
  v_entitlement_id uuid;
begin
  if p_payment_order_id is null
     or p_max_duration_seconds is null or p_max_duration_seconds<30 or p_max_duration_seconds>600
     or p_max_cost_micro_usd is null or p_max_cost_micro_usd<=0
     or p_expires_at is null or p_expires_at<=pg_catalog.now()
     or p_expires_at>pg_catalog.now()+interval '30 days' then
    raise exception 'Invalid First Look Pass grant parameters.';
  end if;
  select o.user_id,o.amount_minor,o.currency,o.status,o.order_type,o.payment_provider
    into v_user_id,v_order_amount,v_order_currency,v_order_status,v_order_type,v_order_provider
  from public.genie_payment_orders o where o.id=p_payment_order_id for update;
  if not found then return pg_catalog.jsonb_build_object('granted',false,'reason','payment_order_not_found'); end if;
  if v_order_type<>'first_look_pass' or v_order_status<>'paid' then
    return pg_catalog.jsonb_build_object('granted',false,'reason','payment_order_not_paid_or_wrong_type');
  end if;
  select count(*)::integer into v_event_count from public.genie_payment_events e
  where e.order_id=p_payment_order_id and e.payment_provider=v_order_provider
    and e.event_type='first_look_pass_payment_succeeded' and e.event_status='succeeded'
    and e.signature_valid=true and e.verified_at is not null
    and e.amount_minor=v_order_amount and e.currency=v_order_currency;
  if v_event_count=0 then return pg_catalog.jsonb_build_object('granted',false,'reason','verified_payment_event_missing'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text,1));
  select e.id into v_existing_id from public.genie_first_look_pass_entitlements e where e.payment_order_id=p_payment_order_id;
  if found then return pg_catalog.jsonb_build_object('granted',true,'idempotent',true,'entitlement_id',v_existing_id); end if;
  select e.id into v_existing_id from public.genie_first_look_pass_entitlements e where e.user_id=v_user_id;
  if found then return pg_catalog.jsonb_build_object('granted',false,'reason','first_look_pass_already_granted'); end if;
  insert into public.genie_first_look_pass_entitlements(
    user_id,payment_order_id,status,sessions_allowed,sessions_used,max_duration_seconds,max_cost_micro_usd,expires_at
  ) values(v_user_id,p_payment_order_id,'active',1,0,p_max_duration_seconds,p_max_cost_micro_usd,p_expires_at)
  returning id into v_entitlement_id;
  insert into public.genie_first_look_pass_usage_ledger(
    entitlement_id,user_id,payment_order_id,entry_type,amount_micro_usd,idempotency_key,metadata
  ) values(v_entitlement_id,v_user_id,p_payment_order_id,'grant',p_max_cost_micro_usd,
    'grant:'||p_payment_order_id::text,
    pg_catalog.jsonb_build_object('max_duration_seconds',p_max_duration_seconds,'max_cost_micro_usd',p_max_cost_micro_usd,'expires_at',p_expires_at));
  return pg_catalog.jsonb_build_object('granted',true,'idempotent',false,'entitlement_id',v_entitlement_id);
end;
$function$


CREATE OR REPLACE FUNCTION public.genie_release_ai_reservation(p_reservation_id uuid, p_reason text DEFAULT 'provider_failed'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_res public.genie_ai_usage_reservations%rowtype;
  v_alloc jsonb;
  v_amount bigint;
  v_included bigint:=0;
  v_topup bigint:=0;
  v_pass public.genie_first_look_pass_entitlements%rowtype;
  v_pass_restored boolean:=false;
begin
  select * into v_res from public.genie_ai_usage_reservations where id=p_reservation_id for update;
  if not found then return pg_catalog.jsonb_build_object('released',false,'reason','reservation_not_found'); end if;
  if v_res.status='released' then return pg_catalog.jsonb_build_object('released',true,'duplicate',true); end if;
  if v_res.status<>'reserved' then return pg_catalog.jsonb_build_object('released',false,'reason','reservation_not_open'); end if;

  if v_res.first_look_pass_entitlement_id is not null then
    select * into v_pass from public.genie_first_look_pass_entitlements
      where id=v_res.first_look_pass_entitlement_id for update;
    if found and v_pass.status='active' and v_pass.expires_at>pg_catalog.now() and v_pass.sessions_used>0 then
      update public.genie_first_look_pass_entitlements
      set sessions_used=sessions_used-1
      where id=v_pass.id;
      v_pass_restored:=true;
    elsif found and v_pass.status='active' and v_pass.expires_at<=pg_catalog.now() then
      update public.genie_first_look_pass_entitlements set status='expired' where id=v_pass.id;
    end if;
    if found then
      insert into public.genie_first_look_pass_usage_ledger(
        entitlement_id,user_id,payment_order_id,reservation_id,entry_type,amount_micro_usd,idempotency_key,metadata
      ) values(
        v_pass.id,v_res.user_id,v_pass.payment_order_id,v_res.id,'release',0,
        'release:'||v_res.id::text,
        pg_catalog.jsonb_build_object('reason',pg_catalog.left(coalesce(p_reason,'provider_failed'),120),
          'sessions_restored',v_pass_restored,'entitlement_status',v_pass.status,'reserved_micro_usd',v_res.reserved_pass_micro_usd)
      );
    end if;
    update public.genie_ai_usage_reservations set status='released',settled_at=pg_catalog.now() where id=v_res.id;
    return pg_catalog.jsonb_build_object('released',true,'duplicate',false,'pass_session_restored',v_pass_restored);
  end if;

  perform 1 from public.genie_wallet_accounts where user_id=v_res.user_id for update;
  for v_alloc in select value from pg_catalog.jsonb_array_elements(v_res.reserved_lots)
  loop
    v_amount:=(v_alloc->>'amount_micro_usd')::bigint;
    update public.genie_wallet_lots set remaining_micro_usd=remaining_micro_usd+v_amount
    where id=(v_alloc->>'lot_id')::uuid and (expires_at is null or expires_at>pg_catalog.now());
    if found then
      if v_alloc->>'account_bucket'='topup' then v_topup:=v_topup+v_amount; else v_included:=v_included+v_amount; end if;
      insert into public.genie_wallet_ledger(user_id,lot_id,reservation_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
      values(v_res.user_id,(v_alloc->>'lot_id')::uuid,v_res.id,'release',v_alloc->>'bucket',v_amount,
        'release:'||v_res.id::text||':'||(v_alloc->>'lot_id'),
        pg_catalog.jsonb_build_object('reason',pg_catalog.left(coalesce(p_reason,'provider_failed'),120)));
    end if;
  end loop;
  update public.genie_wallet_accounts
  set included_balance_micro_usd=included_balance_micro_usd+v_included,
      topup_balance_micro_usd=topup_balance_micro_usd+v_topup,updated_at=pg_catalog.now()
  where user_id=v_res.user_id;
  if v_res.is_free_user then
    update public.genie_company_ai_budget
    set free_user_monthly_reserved_micro_usd=greatest(0,free_user_monthly_reserved_micro_usd-v_res.company_budget_reserved_micro_usd),
      updated_at=pg_catalog.now()
    where singleton_id=1;
  end if;
  update public.genie_ai_usage_reservations set status='released',settled_at=pg_catalog.now() where id=v_res.id;
  return pg_catalog.jsonb_build_object('released',true,'duplicate',false,'returned_micro_usd',v_included+v_topup);
end;
$function$


CREATE OR REPLACE FUNCTION public.genie_revoke_first_look_pass(p_payment_order_id uuid, p_provider_event_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid; v_provider text; v_amount bigint; v_currency char(3);
  v_event_type text; v_event_status text; v_signature_valid boolean; v_verified_at timestamptz;
  v_entitlement_id uuid; v_entitlement_status text; v_order_amount bigint; v_order_currency char(3);
begin
  if p_payment_order_id is null or p_provider_event_id is null or pg_catalog.length(p_provider_event_id)=0 then
    raise exception 'Invalid First Look Pass revocation request.';
  end if;
  select o.user_id,o.payment_provider,o.amount_minor,o.currency into v_user_id,v_provider,v_order_amount,v_order_currency
  from public.genie_payment_orders o where o.id=p_payment_order_id and o.order_type='first_look_pass' for update;
  if not found then return pg_catalog.jsonb_build_object('revoked',false,'reason','payment_order_not_found'); end if;
  select e.amount_minor,e.currency,e.event_type,e.event_status,e.signature_valid,e.verified_at
  into v_amount,v_currency,v_event_type,v_event_status,v_signature_valid,v_verified_at
  from public.genie_payment_events e where e.order_id=p_payment_order_id and e.payment_provider=v_provider and e.provider_event_id=p_provider_event_id;
  if not found or v_event_type not in ('refund_succeeded','chargeback_debited')
     or v_event_status<>'succeeded' or v_signature_valid is distinct from true or v_verified_at is null
     or v_amount<v_order_amount or v_currency<>v_order_currency then
    return pg_catalog.jsonb_build_object('revoked',false,'reason','verified_full_refund_or_chargeback_missing');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text,1));
  select e.id,e.status into v_entitlement_id,v_entitlement_status
  from public.genie_first_look_pass_entitlements e where e.payment_order_id=p_payment_order_id for update;
  if not found then return pg_catalog.jsonb_build_object('revoked',false,'reason','entitlement_not_found'); end if;
  if v_entitlement_status='revoked' then
    return pg_catalog.jsonb_build_object('revoked',true,'idempotent',true,'entitlement_id',v_entitlement_id);
  end if;
  if v_entitlement_status not in ('active','consumed') then
    return pg_catalog.jsonb_build_object('revoked',false,'reason','entitlement_not_active');
  end if;
  update public.genie_first_look_pass_entitlements set status='revoked',revoked_at=pg_catalog.now()
  where id=v_entitlement_id;
  insert into public.genie_first_look_pass_usage_ledger(
    entitlement_id,user_id,payment_order_id,entry_type,amount_micro_usd,idempotency_key,metadata
  ) values(v_entitlement_id,v_user_id,p_payment_order_id,'revoke',0,
    'revoke:'||p_payment_order_id::text||':'||p_provider_event_id,
    pg_catalog.jsonb_build_object('provider_event_id',p_provider_event_id,'previous_status',v_entitlement_status));
  update public.genie_payment_orders set status='refunded',updated_at=pg_catalog.now()
  where id=p_payment_order_id and status in ('paid','partially_refunded');
  return pg_catalog.jsonb_build_object('revoked',true,'idempotent',false,'entitlement_id',v_entitlement_id);
end;
$function$


CREATE OR REPLACE FUNCTION public.genie_settle_ai_usage(p_reservation_id uuid, p_actual_cost_micro_usd bigint, p_provider_event_id text, p_provider_request_id text DEFAULT NULL::text, p_evidence_status text DEFAULT 'estimated'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_res public.genie_ai_usage_reservations%rowtype;
  v_alloc jsonb;
  v_charge_remaining bigint;
  v_alloc_amount bigint;
  v_charge bigint;
  v_refund bigint;
  v_refund_total bigint := 0;
  v_included_refund bigint := 0;
  v_topup_refund bigint := 0;
  v_actual bigint;
  v_absorbed bigint;
  v_pass public.genie_first_look_pass_entitlements%rowtype;
begin
  if p_reservation_id is null or p_actual_cost_micro_usd is null or p_actual_cost_micro_usd<0
     or p_evidence_status not in ('estimated','confirmed','reconciled') then
    return pg_catalog.jsonb_build_object('settled',false,'reason','invalid_settlement');
  end if;

  select * into v_res from public.genie_ai_usage_reservations where id=p_reservation_id for update;
  if not found then return pg_catalog.jsonb_build_object('settled',false,'reason','reservation_not_found'); end if;
  if v_res.status='settled' then
    return pg_catalog.jsonb_build_object('settled',true,'duplicate',true,'actual_cost_micro_usd',v_res.settled_cost_micro_usd);
  end if;
  if v_res.status<>'reserved' then
    return pg_catalog.jsonb_build_object('settled',false,'reason','reservation_not_open','status',v_res.status);
  end if;

  v_actual:=p_actual_cost_micro_usd;
  if v_res.first_look_pass_entitlement_id is not null then
    select * into v_pass from public.genie_first_look_pass_entitlements
      where id=v_res.first_look_pass_entitlement_id for update;
    if not found then return pg_catalog.jsonb_build_object('settled',false,'reason','pass_entitlement_missing'); end if;
    v_absorbed:=greatest(0,v_actual-v_res.reserved_pass_micro_usd);
    if v_pass.status='active' then
      update public.genie_first_look_pass_entitlements
      set status='consumed',consumed_at=pg_catalog.now()
      where id=v_pass.id;
    end if;
    insert into public.genie_first_look_pass_usage_ledger(
      entitlement_id,user_id,payment_order_id,reservation_id,entry_type,amount_micro_usd,idempotency_key,metadata
    ) values(
      v_pass.id,v_res.user_id,v_pass.payment_order_id,v_res.id,'settle',-v_actual,
      'settle:'||v_res.id::text,
      pg_catalog.jsonb_build_object('actual_cost_micro_usd',v_actual,'reserved_micro_usd',v_res.reserved_pass_micro_usd,
        'company_absorbed_micro_usd',v_absorbed,'provider_event_id',p_provider_event_id,
        'provider_request_id',p_provider_request_id,'evidence_status',p_evidence_status)
    );
    update public.genie_ai_usage_reservations
    set settled_cost_micro_usd=v_actual,provider_event_id=p_provider_event_id,
      company_absorbed_micro_usd=v_absorbed,status='settled',settled_at=pg_catalog.now()
    where id=v_res.id;
    return pg_catalog.jsonb_build_object('settled',true,'duplicate',false,'pass_session',true,
      'actual_cost_micro_usd',v_actual,'wallet_charged_micro_usd',0,'pass_cost_micro_usd',v_actual,
      'company_absorbed_micro_usd',v_absorbed);
  end if;

  v_absorbed:=greatest(0,v_actual-v_res.reserved_cost_micro_usd);
  v_charge_remaining:=least(v_actual,v_res.reserved_cost_micro_usd);
  perform 1 from public.genie_wallet_accounts where user_id=v_res.user_id for update;
  for v_alloc in select value from pg_catalog.jsonb_array_elements(v_res.reserved_lots)
  loop
    v_alloc_amount:=(v_alloc->>'amount_micro_usd')::bigint;
    v_charge:=least(v_charge_remaining,v_alloc_amount);
    v_refund:=v_alloc_amount-v_charge;
    v_charge_remaining:=v_charge_remaining-v_charge;
    if v_refund>0 then
      update public.genie_wallet_lots set remaining_micro_usd=remaining_micro_usd+v_refund
      where id=(v_alloc->>'lot_id')::uuid and (expires_at is null or expires_at>pg_catalog.now());
      if found then
        if v_alloc->>'account_bucket'='topup' then v_topup_refund:=v_topup_refund+v_refund;
        else v_included_refund:=v_included_refund+v_refund; end if;
        v_refund_total:=v_refund_total+v_refund;
        insert into public.genie_wallet_ledger(user_id,lot_id,reservation_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
        values(v_res.user_id,(v_alloc->>'lot_id')::uuid,v_res.id,'release',v_alloc->>'bucket',v_refund,
          'settle-release:'||v_res.id::text||':'||(v_alloc->>'lot_id'),
          pg_catalog.jsonb_build_object('actual_cost_micro_usd',v_actual));
      end if;
    end if;
  end loop;
  update public.genie_wallet_accounts
  set included_balance_micro_usd=included_balance_micro_usd+v_included_refund,
      topup_balance_micro_usd=topup_balance_micro_usd+v_topup_refund,updated_at=pg_catalog.now()
  where user_id=v_res.user_id;
  insert into public.genie_wallet_ledger(user_id,reservation_id,entry_type,amount_micro_usd,idempotency_key,metadata)
  values(v_res.user_id,v_res.id,'settle',0,'settle:'||v_res.id::text,
    pg_catalog.jsonb_build_object('actual_cost_micro_usd',v_actual,'reserved_micro_usd',v_res.reserved_cost_micro_usd,
      'company_absorbed_micro_usd',v_absorbed,'provider_event_id',p_provider_event_id,
      'provider_request_id',p_provider_request_id,'evidence_status',p_evidence_status));
  if v_res.is_free_user then
    update public.genie_company_ai_budget
    set free_user_monthly_reserved_micro_usd=greatest(0,free_user_monthly_reserved_micro_usd-v_res.company_budget_reserved_micro_usd),
      free_user_monthly_spend_micro_usd=free_user_monthly_spend_micro_usd+v_actual,updated_at=pg_catalog.now()
    where singleton_id=1;
  end if;
  update public.genie_ai_usage_reservations
  set settled_cost_micro_usd=v_actual,provider_event_id=p_provider_event_id,
    company_absorbed_micro_usd=v_absorbed,status='settled',settled_at=pg_catalog.now()
  where id=v_res.id;
  return pg_catalog.jsonb_build_object('settled',true,'duplicate',false,'actual_cost_micro_usd',v_actual,
    'wallet_charged_micro_usd',least(v_actual,v_res.reserved_cost_micro_usd),
    'refunded_micro_usd',v_refund_total,'company_absorbed_micro_usd',v_absorbed);
end;
$function$

