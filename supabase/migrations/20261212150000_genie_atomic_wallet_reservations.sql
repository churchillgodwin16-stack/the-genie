-- Genie atomic wallet reservations, grants, settlements and release.
-- Functions are service-role-only; customer-facing AI billing remains disabled until plans and allowances are configured.

alter table public.genie_ai_usage_reservations
  add column if not exists reserved_lots jsonb not null default '[]'::jsonb,
  add column if not exists is_free_user boolean not null default false,
  add column if not exists company_budget_reserved_micro_usd bigint not null default 0,
  add column if not exists company_absorbed_micro_usd bigint not null default 0;

alter table public.genie_company_ai_budget
  add column if not exists free_user_monthly_reserved_micro_usd bigint not null default 0
  check (free_user_monthly_reserved_micro_usd >= 0);

CREATE OR REPLACE FUNCTION public.genie_expire_wallet_lots(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_included bigint:=0;
  v_topup bigint:=0;
begin
  perform 1 from public.genie_wallet_accounts where user_id=p_user_id for update;

  with to_expire as (
    select id,bucket,remaining_micro_usd
    from public.genie_wallet_lots
    where user_id=p_user_id and remaining_micro_usd>0 and expires_at is not null and expires_at<=now()
    for update
  ),
  expired as (
    update public.genie_wallet_lots l
    set remaining_micro_usd=0
    from to_expire e
    where l.id=e.id
    returning e.bucket,e.remaining_micro_usd
  )
  select
    coalesce(sum(remaining_micro_usd) filter(where bucket in ('included','promotional','adjustment')),0),
    coalesce(sum(remaining_micro_usd) filter(where bucket='topup'),0)
  into v_included,v_topup
  from expired;

  update public.genie_wallet_accounts
  set included_balance_micro_usd=greatest(0,included_balance_micro_usd-v_included),
      topup_balance_micro_usd=greatest(0,topup_balance_micro_usd-v_topup),
      updated_at=now()
  where user_id=p_user_id;

  return jsonb_build_object('expired_included_micro_usd',v_included,'expired_topup_micro_usd',v_topup);
end;
$function$


CREATE OR REPLACE FUNCTION public.genie_grant_wallet_credit(p_user_id uuid, p_bucket text, p_source_type text, p_amount_micro_usd bigint, p_expires_at timestamp with time zone, p_idempotency_key text, p_source_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lot_id uuid;
  v_existing public.genie_wallet_lots%rowtype;
  v_bucket text;
begin
  if p_user_id is null or p_amount_micro_usd is null or p_amount_micro_usd <= 0
     or p_idempotency_key is null or length(trim(p_idempotency_key)) < 8
     or coalesce(p_bucket,'') not in ('included','topup','promotional','adjustment')
     or coalesce(p_source_type,'') not in ('subscription','topup_purchase','promotion','admin_adjustment','refund') then
    raise exception 'Invalid wallet credit grant.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_idempotency_key, 0));

  select * into v_existing from public.genie_wallet_lots
  where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('granted', false, 'duplicate', true, 'lot_id', v_existing.id,
      'remaining_micro_usd', v_existing.remaining_micro_usd);
  end if;

  v_bucket := case when p_bucket in ('promotional','adjustment') then 'included' else p_bucket end;
  insert into public.genie_wallet_accounts(user_id) values (p_user_id)
  on conflict (user_id) do nothing;

  insert into public.genie_wallet_lots(
    user_id,bucket,source_type,source_reference,granted_micro_usd,remaining_micro_usd,expires_at,idempotency_key
  ) values (
    p_user_id,p_bucket,p_source_type,p_source_reference,p_amount_micro_usd,p_amount_micro_usd,p_expires_at,p_idempotency_key
  ) returning id into v_lot_id;

  update public.genie_wallet_accounts
  set included_balance_micro_usd = included_balance_micro_usd +
        case when v_bucket = 'included' then p_amount_micro_usd else 0 end,
      topup_balance_micro_usd = topup_balance_micro_usd +
        case when v_bucket = 'topup' then p_amount_micro_usd else 0 end,
      updated_at = now()
  where user_id = p_user_id;

  insert into public.genie_wallet_ledger(user_id,lot_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
  values (p_user_id,v_lot_id,case when p_bucket='topup' then 'topup' else 'grant' end,p_bucket,
    p_amount_micro_usd,'grant:'||p_idempotency_key,jsonb_build_object('source_type',p_source_type,'source_reference',p_source_reference));

  return jsonb_build_object('granted', true, 'duplicate', false, 'lot_id', v_lot_id,
    'amount_micro_usd', p_amount_micro_usd, 'bucket', p_bucket);
end;
$function$


CREATE OR REPLACE FUNCTION public.genie_reserve_ai_usage(p_user_id uuid, p_idempotency_key text, p_feature text, p_max_cost_micro_usd bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.genie_ai_usage_reservations%rowtype;
  v_plan_code text;
  v_plan_active boolean;
  v_is_free boolean;
  v_emergency_stop boolean;
  v_budget_cap bigint;
  v_budget_spend bigint;
  v_budget_reserved bigint;
  v_budget_period timestamptz;
  v_available_lots bigint;
  v_remaining bigint;
  v_lot record;
  v_allocations jsonb := '[]'::jsonb;
  v_included bigint := 0;
  v_topup bigint := 0;
  v_reservation_id uuid;
  v_now timestamptz := now();
begin
  if p_user_id is null or p_idempotency_key is null or length(trim(p_idempotency_key)) < 8
     or p_feature is null or length(trim(p_feature)) < 2
     or p_max_cost_micro_usd is null or p_max_cost_micro_usd <= 0
     or p_max_cost_micro_usd > 1000000000 then
    return jsonb_build_object('allowed',false,'reason','invalid_reservation');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_idempotency_key, 0));

  select * into v_existing from public.genie_ai_usage_reservations
  where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    return jsonb_build_object('allowed',v_existing.status='reserved','duplicate',true,
      'reservation_id',v_existing.id,'status',v_existing.status,
      'reserved_micro_usd',v_existing.reserved_cost_micro_usd);
  end if;

  select emergency_stop,free_user_monthly_cap_micro_usd,
    free_user_monthly_spend_micro_usd,free_user_monthly_reserved_micro_usd,period_start
  into v_emergency_stop,v_budget_cap,v_budget_spend,v_budget_reserved,v_budget_period
  from public.genie_company_ai_budget where singleton_id=1 for update;

  if coalesce(v_emergency_stop,false) then
    return jsonb_build_object('allowed',false,'reason','company_emergency_stop');
  end if;

  select bp.plan_code,bp.is_active
  into v_plan_code,v_plan_active
  from public.genie_user_subscriptions s
  join public.genie_billing_plans bp on bp.id=s.plan_id
  where s.user_id=p_user_id and s.status in ('active','trialing')
    and (s.current_period_end is null or s.current_period_end > v_now)
  order by s.created_at desc limit 1;

  if not found then
    select plan_code,is_active into v_plan_code,v_plan_active
    from public.genie_billing_plans
    where plan_code='free' and effective_from<=current_date
      and (effective_to is null or effective_to>=current_date)
    order by plan_version desc limit 1;
  end if;

  if v_plan_code is null or not coalesce(v_plan_active,false) then
    return jsonb_build_object('allowed',false,'reason','plan_not_enabled');
  end if;
  v_is_free := v_plan_code='free';

  if v_is_free then
    if v_budget_period < date_trunc('month',v_now) then
      update public.genie_company_ai_budget
      set period_start=date_trunc('month',v_now),
          free_user_monthly_spend_micro_usd=0,
          free_user_monthly_reserved_micro_usd=0,
          updated_at=v_now
      where singleton_id=1;
      v_budget_spend := 0;
      v_budget_reserved := 0;
    end if;
    if coalesce(v_budget_cap,0)=0 or v_budget_spend+v_budget_reserved+p_max_cost_micro_usd>v_budget_cap then
      return jsonb_build_object('allowed',false,'reason','free_company_budget_exhausted');
    end if;
  end if;

  insert into public.genie_wallet_accounts(user_id) values (p_user_id)
  on conflict (user_id) do nothing;

  perform 1 from public.genie_wallet_accounts where user_id=p_user_id for update; perform public.genie_expire_wallet_lots(p_user_id);

  select
    coalesce(sum(remaining_micro_usd) filter (where bucket in ('included','promotional','adjustment')),0)
    + coalesce(sum(remaining_micro_usd) filter (where bucket='topup'),0)
  into v_available_lots
  from public.genie_wallet_lots
  where user_id=p_user_id and remaining_micro_usd>0
    and (expires_at is null or expires_at>v_now)
    and bucket in ('included','topup','promotional','adjustment');

  if coalesce(v_available_lots,0)<p_max_cost_micro_usd then
    return jsonb_build_object('allowed',false,'reason','insufficient_ai_balance',
      'available_micro_usd',coalesce(v_available_lots,0),'required_micro_usd',p_max_cost_micro_usd);
  end if;

  v_remaining := p_max_cost_micro_usd;
  for v_lot in
    select id,bucket,remaining_micro_usd
    from public.genie_wallet_lots
    where user_id=p_user_id and remaining_micro_usd>0
      and (expires_at is null or expires_at>v_now)
      and bucket in ('included','topup','promotional','adjustment')
    order by case when bucket in ('included','promotional','adjustment') then 0 else 1 end,
      expires_at asc nulls last,created_at asc
    for update
  loop
    exit when v_remaining<=0;
    declare
      v_take bigint := least(v_remaining,v_lot.remaining_micro_usd);
      v_account_bucket text := case when v_lot.bucket='topup' then 'topup' else 'included' end;
    begin
      update public.genie_wallet_lots set remaining_micro_usd=remaining_micro_usd-v_take
      where id=v_lot.id;
      v_allocations := v_allocations || jsonb_build_array(jsonb_build_object(
        'lot_id',v_lot.id,'bucket',v_lot.bucket,'account_bucket',v_account_bucket,'amount_micro_usd',v_take
      ));
      if v_account_bucket='topup' then v_topup:=v_topup+v_take; else v_included:=v_included+v_take; end if;
      insert into public.genie_wallet_ledger(user_id,lot_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
      values(p_user_id,v_lot.id,'reserve',v_lot.bucket,-v_take,
        'reserve:'||p_user_id::text||':'||p_idempotency_key||':'||v_lot.id::text,
        jsonb_build_object('feature',p_feature,'reservation_key',p_idempotency_key));
      v_remaining := v_remaining-v_take;
    end;
  end loop;

  update public.genie_wallet_accounts
  set included_balance_micro_usd=included_balance_micro_usd-v_included,
      topup_balance_micro_usd=topup_balance_micro_usd-v_topup,
      updated_at=v_now
  where user_id=p_user_id;

  insert into public.genie_ai_usage_reservations(
    user_id,idempotency_key,feature,estimated_cost_micro_usd,reserved_cost_micro_usd,
    status,expires_at,reserved_lots,is_free_user,company_budget_reserved_micro_usd
  ) values (
    p_user_id,p_idempotency_key,p_feature,p_max_cost_micro_usd,p_max_cost_micro_usd,
    'reserved',v_now+interval '10 minutes',v_allocations,v_is_free,
    case when v_is_free then p_max_cost_micro_usd else 0 end
  ) returning id into v_reservation_id;

  if v_is_free then
    update public.genie_company_ai_budget
    set free_user_monthly_reserved_micro_usd=free_user_monthly_reserved_micro_usd+p_max_cost_micro_usd,
      updated_at=v_now
    where singleton_id=1;
  end if;

  return jsonb_build_object('allowed',true,'duplicate',false,'reservation_id',v_reservation_id,
    'reserved_micro_usd',p_max_cost_micro_usd,'expires_at',v_now+interval '10 minutes',
    'plan_code',v_plan_code,'is_free_user',v_is_free);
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
begin
  if p_reservation_id is null or p_actual_cost_micro_usd is null or p_actual_cost_micro_usd<0
     or p_evidence_status not in ('estimated','confirmed','reconciled') then
    return jsonb_build_object('settled',false,'reason','invalid_settlement');
  end if;

  select * into v_res from public.genie_ai_usage_reservations
  where id=p_reservation_id for update;
  if not found then return jsonb_build_object('settled',false,'reason','reservation_not_found'); end if;
  if v_res.status='settled' then
    return jsonb_build_object('settled',true,'duplicate',true,'actual_cost_micro_usd',v_res.settled_cost_micro_usd);
  end if;
  if v_res.status<>'reserved' then
    return jsonb_build_object('settled',false,'reason','reservation_not_open','status',v_res.status);
  end if;

  v_actual:=p_actual_cost_micro_usd;
  v_absorbed:=greatest(0,v_actual-v_res.reserved_cost_micro_usd);
  v_charge_remaining:=least(v_actual,v_res.reserved_cost_micro_usd);

  perform 1 from public.genie_wallet_accounts where user_id=v_res.user_id for update;

  for v_alloc in select value from jsonb_array_elements(v_res.reserved_lots)
  loop
    v_alloc_amount:=(v_alloc->>'amount_micro_usd')::bigint;
    v_charge:=least(v_charge_remaining,v_alloc_amount);
    v_refund:=v_alloc_amount-v_charge;
    v_charge_remaining:=v_charge_remaining-v_charge;

    if v_refund>0 then
      update public.genie_wallet_lots
      set remaining_micro_usd=remaining_micro_usd+v_refund
      where id=(v_alloc->>'lot_id')::uuid
        and (expires_at is null or expires_at>now());
      if found then
        if v_alloc->>'account_bucket'='topup' then v_topup_refund:=v_topup_refund+v_refund;
        else v_included_refund:=v_included_refund+v_refund; end if;
        v_refund_total:=v_refund_total+v_refund;
        insert into public.genie_wallet_ledger(user_id,lot_id,reservation_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
        values(v_res.user_id,(v_alloc->>'lot_id')::uuid,v_res.id,'release',v_alloc->>'bucket',v_refund,
          'settle-release:'||v_res.id::text||':'||(v_alloc->>'lot_id'),
          jsonb_build_object('actual_cost_micro_usd',v_actual));
      end if;
    end if;
  end loop;

  update public.genie_wallet_accounts
  set included_balance_micro_usd=included_balance_micro_usd+v_included_refund,
      topup_balance_micro_usd=topup_balance_micro_usd+v_topup_refund,
      updated_at=now()
  where user_id=v_res.user_id;

  insert into public.genie_wallet_ledger(user_id,reservation_id,entry_type,amount_micro_usd,idempotency_key,metadata)
  values(v_res.user_id,v_res.id,'settle',0,'settle:'||v_res.id::text,
    jsonb_build_object('actual_cost_micro_usd',v_actual,'reserved_micro_usd',v_res.reserved_cost_micro_usd,
      'company_absorbed_micro_usd',v_absorbed,'provider_event_id',p_provider_event_id,
      'provider_request_id',p_provider_request_id,'evidence_status',p_evidence_status));

  if v_res.is_free_user then
    update public.genie_company_ai_budget
    set free_user_monthly_reserved_micro_usd=greatest(0,free_user_monthly_reserved_micro_usd-v_res.company_budget_reserved_micro_usd),
      free_user_monthly_spend_micro_usd=free_user_monthly_spend_micro_usd+v_actual,
      updated_at=now()
    where singleton_id=1;
  end if;

  update public.genie_ai_usage_reservations
  set settled_cost_micro_usd=v_actual,provider_event_id=p_provider_event_id,
      company_absorbed_micro_usd=v_absorbed,status='settled',settled_at=now()
  where id=v_res.id;

  return jsonb_build_object('settled',true,'duplicate',false,'actual_cost_micro_usd',v_actual,
    'wallet_charged_micro_usd',least(v_actual,v_res.reserved_cost_micro_usd),
    'refunded_micro_usd',v_refund_total,'company_absorbed_micro_usd',v_absorbed);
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
begin
  select * into v_res from public.genie_ai_usage_reservations
  where id=p_reservation_id for update;
  if not found then return jsonb_build_object('released',false,'reason','reservation_not_found'); end if;
  if v_res.status='released' then return jsonb_build_object('released',true,'duplicate',true); end if;
  if v_res.status<>'reserved' then return jsonb_build_object('released',false,'reason','reservation_not_open'); end if;

  perform 1 from public.genie_wallet_accounts where user_id=v_res.user_id for update;
  for v_alloc in select value from jsonb_array_elements(v_res.reserved_lots)
  loop
    v_amount:=(v_alloc->>'amount_micro_usd')::bigint;
    update public.genie_wallet_lots
    set remaining_micro_usd=remaining_micro_usd+v_amount
    where id=(v_alloc->>'lot_id')::uuid and (expires_at is null or expires_at>now());
    if found then
      if v_alloc->>'account_bucket'='topup' then v_topup:=v_topup+v_amount; else v_included:=v_included+v_amount; end if;
      insert into public.genie_wallet_ledger(user_id,lot_id,reservation_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
      values(v_res.user_id,(v_alloc->>'lot_id')::uuid,v_res.id,'release',v_alloc->>'bucket',v_amount,
        'release:'||v_res.id::text||':'||(v_alloc->>'lot_id'),
        jsonb_build_object('reason',left(coalesce(p_reason,'provider_failed'),120)));
    end if;
  end loop;

  update public.genie_wallet_accounts
  set included_balance_micro_usd=included_balance_micro_usd+v_included,
      topup_balance_micro_usd=topup_balance_micro_usd+v_topup,updated_at=now()
  where user_id=v_res.user_id;

  if v_res.is_free_user then
    update public.genie_company_ai_budget
    set free_user_monthly_reserved_micro_usd=greatest(0,free_user_monthly_reserved_micro_usd-v_res.company_budget_reserved_micro_usd),
      updated_at=now()
    where singleton_id=1;
  end if;

  update public.genie_ai_usage_reservations set status='released',settled_at=now()
  where id=v_res.id;

  return jsonb_build_object('released',true,'duplicate',false,'returned_micro_usd',v_included+v_topup);
end;
$function$


CREATE OR REPLACE FUNCTION public.prevent_genie_wallet_ledger_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- Allow PostgreSQL's internal FK cascade/set-null actions only. Direct application
  -- UPDATE/DELETE remains forbidden; corrections must be compensating ledger rows.
  if pg_trigger_depth() > 1 then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  raise exception 'Genie wallet ledger entries are immutable; write a compensating adjustment instead.';
end;
$function$


drop trigger if exists genie_wallet_ledger_immutable on public.genie_wallet_ledger;
create trigger genie_wallet_ledger_immutable
before update or delete on public.genie_wallet_ledger
for each row execute function public.prevent_genie_wallet_ledger_mutation();

revoke all on function public.genie_expire_wallet_lots(uuid) from public,anon,authenticated;
revoke all on function public.genie_grant_wallet_credit(uuid,text,text,bigint,timestamptz,text,text) from public,anon,authenticated;
revoke all on function public.genie_reserve_ai_usage(uuid,text,text,bigint) from public,anon,authenticated;
revoke all on function public.genie_settle_ai_usage(uuid,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.genie_release_ai_reservation(uuid,text) from public,anon,authenticated;
revoke all on function public.prevent_genie_wallet_ledger_mutation() from public,anon,authenticated;

grant execute on function public.genie_expire_wallet_lots(uuid) to service_role;
grant execute on function public.genie_grant_wallet_credit(uuid,text,text,bigint,timestamptz,text,text) to service_role;
grant execute on function public.genie_reserve_ai_usage(uuid,text,text,bigint) to service_role;
grant execute on function public.genie_settle_ai_usage(uuid,bigint,text,text,text) to service_role;
grant execute on function public.genie_release_ai_reservation(uuid,text) to service_role;

comment on function public.genie_reserve_ai_usage(uuid,text,text,bigint) is
  'Atomically reserves a user wallet amount before a provider request; service-role only.';
comment on function public.genie_settle_ai_usage(uuid,bigint,text,text,text) is
  'Idempotently settles provider usage and returns unused reservation to unexpired credit lots.';
comment on function public.genie_release_ai_reservation(uuid,text) is
  'Releases a reservation after provider failure and restores unexpired wallet credit lots.';
