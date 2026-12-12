create or replace function public.genie_grant_first_look_pass(
  p_payment_order_id uuid,
  p_max_duration_seconds integer,
  p_max_cost_micro_usd bigint,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid; v_order_amount bigint; v_order_currency char(3); v_order_status text; v_order_type text;
  v_existing_id uuid; v_event_count integer; v_entitlement_id uuid;
begin
  if p_payment_order_id is null or p_max_duration_seconds is null or p_max_duration_seconds<30 or p_max_duration_seconds>600
     or p_max_cost_micro_usd is null or p_max_cost_micro_usd<=0 or p_expires_at is null
     or p_expires_at<=pg_catalog.now() or p_expires_at>pg_catalog.now()+interval '30 days' then
    raise exception 'Invalid First Look Pass grant parameters.';
  end if;
  select o.user_id,o.amount_minor,o.currency,o.status,o.order_type
    into v_user_id,v_order_amount,v_order_currency,v_order_status,v_order_type
  from public.genie_payment_orders o where o.id=p_payment_order_id for update;
  if not found then return pg_catalog.jsonb_build_object('granted',false,'reason','payment_order_not_found'); end if;
  if v_order_type<>'first_look_pass' or v_order_status<>'paid' then
    return pg_catalog.jsonb_build_object('granted',false,'reason','payment_order_not_paid_or_wrong_type');
  end if;
  select count(*)::integer into v_event_count
  from public.genie_payment_events e
  where e.order_id=p_payment_order_id and e.payment_provider=o.payment_provider
    and e.event_type='first_look_pass_payment_succeeded' and e.event_status='succeeded'
    and e.signature_valid=true and e.verified_at is not null
    and e.amount_minor=v_order_amount and e.currency=v_order_currency;
  if v_event_count=0 then return pg_catalog.jsonb_build_object('granted',false,'reason','verified_payment_event_missing'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text,1));
  select e.id into v_existing_id from public.genie_first_look_pass_entitlements e where e.payment_order_id=p_payment_order_id;
  if found then return pg_catalog.jsonb_build_object('granted',true,'idempotent',true,'entitlement_id',v_existing_id); end if;
  select e.id into v_existing_id from public.genie_first_look_pass_entitlements e where e.user_id=v_user_id;
  if found then return pg_catalog.jsonb_build_object('granted',false,'reason','first_look_pass_already_granted'); end if;
  insert into public.genie_first_look_pass_entitlements(user_id,payment_order_id,status,sessions_allowed,sessions_used,max_duration_seconds,max_cost_micro_usd,expires_at)
  values(v_user_id,p_payment_order_id,'active',1,0,p_max_duration_seconds,p_max_cost_micro_usd,p_expires_at)
  returning id into v_entitlement_id;
  return pg_catalog.jsonb_build_object('granted',true,'idempotent',false,'entitlement_id',v_entitlement_id);
end;
$$;
revoke all on function public.genie_grant_first_look_pass(uuid,integer,bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.genie_grant_first_look_pass(uuid,integer,bigint,timestamptz) to service_role;
