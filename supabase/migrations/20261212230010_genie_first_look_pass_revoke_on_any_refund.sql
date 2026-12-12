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
     or v_amount<=0 or v_currency<>v_order_currency then
    return pg_catalog.jsonb_build_object('revoked',false,'reason','verified_refund_or_chargeback_missing');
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
  update public.genie_payment_orders
  set status=case when v_event_type='refund_succeeded' and v_amount<v_order_amount then 'partially_refunded' else 'refunded' end,
      updated_at=pg_catalog.now()
  where id=p_payment_order_id and status in ('paid','partially_refunded');
  return pg_catalog.jsonb_build_object('revoked',true,'idempotent',false,'entitlement_id',v_entitlement_id);
end;
$function$
