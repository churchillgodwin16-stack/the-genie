alter table public.genie_billing_controls
  add column if not exists realtime_reservation_cap_micro_usd bigint,
  add column if not exists realtime_reservation_ttl_seconds integer not null default 900,
  add column if not exists realtime_max_duration_seconds integer not null default 600;
alter table public.genie_billing_plans
  add column if not exists daily_ai_cost_cap_micro_usd bigint,
  add column if not exists monthly_ai_cost_cap_micro_usd bigint;
alter table public.genie_billing_plans
  drop constraint if exists genie_billing_plans_daily_ai_cap_check,
  drop constraint if exists genie_billing_plans_monthly_ai_cap_check;
alter table public.genie_billing_plans
  add constraint genie_billing_plans_daily_ai_cap_check check (daily_ai_cost_cap_micro_usd is null or daily_ai_cost_cap_micro_usd>0),
  add constraint genie_billing_plans_monthly_ai_cap_check check (monthly_ai_cost_cap_micro_usd is null or monthly_ai_cost_cap_micro_usd>0);
alter table public.genie_billing_controls
  drop constraint if exists genie_billing_controls_realtime_cap_check,
  drop constraint if exists genie_billing_controls_realtime_ttl_check,
  drop constraint if exists genie_billing_controls_realtime_duration_check;
alter table public.genie_billing_controls
  add constraint genie_billing_controls_realtime_cap_check check (realtime_reservation_cap_micro_usd is null or realtime_reservation_cap_micro_usd>0),
  add constraint genie_billing_controls_realtime_ttl_check check (realtime_reservation_ttl_seconds between 60 and 3600),
  add constraint genie_billing_controls_realtime_duration_check check (realtime_max_duration_seconds between 30 and 600);

create or replace function public.genie_reserve_ai_usage(
  p_user_id uuid,p_idempotency_key text,p_feature text,p_max_cost_micro_usd bigint,p_reservation_ttl_seconds integer default 600
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_existing public.genie_ai_usage_reservations%rowtype;
  v_plan_code text; v_plan_active boolean; v_is_free boolean; v_emergency_stop boolean;
  v_daily_cap bigint; v_monthly_cap bigint; v_daily_committed bigint; v_monthly_committed bigint;
  v_period_start timestamptz; v_period_end timestamptz; v_day_start timestamptz;
  v_budget_cap bigint; v_budget_spend bigint; v_budget_reserved bigint; v_budget_period timestamptz;
  v_available_lots bigint; v_remaining bigint; v_lot record; v_allocations jsonb := '[]'::jsonb;
  v_included bigint := 0; v_topup bigint := 0; v_reservation_id uuid; v_now timestamptz := now(); v_expires_at timestamptz;
begin
  if p_user_id is null or p_idempotency_key is null or length(trim(p_idempotency_key))<8
     or p_feature is null or length(trim(p_feature))<2
     or p_max_cost_micro_usd is null or p_max_cost_micro_usd<=0 or p_max_cost_micro_usd>1000000000
     or p_reservation_ttl_seconds is null or p_reservation_ttl_seconds<60 or p_reservation_ttl_seconds>3600 then
    return jsonb_build_object('allowed',false,'reason','invalid_reservation');
  end if;
  v_expires_at:=v_now+make_interval(secs=>p_reservation_ttl_seconds);
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_idempotency_key,0));
  select * into v_existing from public.genie_ai_usage_reservations where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    return jsonb_build_object('allowed',v_existing.status='reserved','duplicate',true,'reservation_id',v_existing.id,
      'status',v_existing.status,'reserved_micro_usd',v_existing.reserved_cost_micro_usd,'expires_at',v_existing.expires_at);
  end if;
  select emergency_stop,free_user_monthly_cap_micro_usd,free_user_monthly_spend_micro_usd,free_user_monthly_reserved_micro_usd,period_start
    into v_emergency_stop,v_budget_cap,v_budget_spend,v_budget_reserved,v_budget_period
  from public.genie_company_ai_budget where singleton_id=1 for update;
  if coalesce(v_emergency_stop,false) then return jsonb_build_object('allowed',false,'reason','company_emergency_stop'); end if;
  select bp.plan_code,bp.is_active,bp.daily_ai_cost_cap_micro_usd,bp.monthly_ai_cost_cap_micro_usd,
    s.current_period_start,s.current_period_end
  into v_plan_code,v_plan_active,v_daily_cap,v_monthly_cap,v_period_start,v_period_end
  from public.genie_user_subscriptions s join public.genie_billing_plans bp on bp.id=s.plan_id
  where s.user_id=p_user_id and s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end>v_now)
  order by s.created_at desc limit 1;
  if not found then
    select plan_code,is_active,daily_ai_cost_cap_micro_usd,monthly_ai_cost_cap_micro_usd
    into v_plan_code,v_plan_active,v_daily_cap,v_monthly_cap
    from public.genie_billing_plans
    where plan_code='free' and effective_from<=current_date and (effective_to is null or effective_to>=current_date)
    order by plan_version desc limit 1;
    v_period_start:=date_trunc('month',v_now);
    v_period_end:=v_period_start+interval '1 month';
  end if;
  if v_plan_code is null or not coalesce(v_plan_active,false) then return jsonb_build_object('allowed',false,'reason','plan_not_enabled'); end if;
  v_is_free:=v_plan_code='free';
  if v_daily_cap is null or v_monthly_cap is null then
    return jsonb_build_object('allowed',false,'reason','plan_spend_limits_unconfigured');
  end if;
  v_period_start:=coalesce(v_period_start,date_trunc('month',v_now));
  v_period_end:=coalesce(v_period_end,v_period_start+interval '1 month');
  v_day_start:=date_trunc('day',v_now);
  if v_period_end<=v_period_start or v_period_start>v_now then
    return jsonb_build_object('allowed',false,'reason','invalid_plan_billing_period');
  end if;
  if v_is_free then
    if v_budget_period<date_trunc('month',v_now) then
      update public.genie_company_ai_budget set period_start=date_trunc('month',v_now),free_user_monthly_spend_micro_usd=0,
        free_user_monthly_reserved_micro_usd=0,updated_at=v_now where singleton_id=1;
      v_budget_spend:=0; v_budget_reserved:=0;
    end if;
    if coalesce(v_budget_cap,0)=0 or v_budget_spend+v_budget_reserved+p_max_cost_micro_usd>v_budget_cap then
      return jsonb_build_object('allowed',false,'reason','free_company_budget_exhausted');
    end if;
  end if;
  insert into public.genie_wallet_accounts(user_id) values(p_user_id) on conflict(user_id) do nothing;
  perform 1 from public.genie_wallet_accounts where user_id=p_user_id for update;
  select
    coalesce(sum(case when r.status='reserved' then r.reserved_cost_micro_usd else coalesce(r.settled_cost_micro_usd,0) end)
      filter(where r.status in ('reserved','settled') and r.created_at>=v_day_start),0),
    coalesce(sum(case when r.status='reserved' then r.reserved_cost_micro_usd else coalesce(r.settled_cost_micro_usd,0) end)
      filter(where r.status in ('reserved','settled') and r.created_at>=v_period_start and r.created_at<v_period_end),0)
  into v_daily_committed,v_monthly_committed
  from public.genie_ai_usage_reservations r
  where r.user_id=p_user_id and r.status in ('reserved','settled');
  if v_daily_committed+p_max_cost_micro_usd>v_daily_cap then
    return jsonb_build_object('allowed',false,'reason','user_daily_ai_cap_reached','daily_cap_micro_usd',v_daily_cap,'daily_committed_micro_usd',v_daily_committed);
  end if;
  if v_monthly_committed+p_max_cost_micro_usd>v_monthly_cap then
    return jsonb_build_object('allowed',false,'reason','user_monthly_ai_cap_reached','monthly_cap_micro_usd',v_monthly_cap,'monthly_committed_micro_usd',v_monthly_committed);
  end if;
  perform public.genie_expire_wallet_lots(p_user_id);
  select coalesce(sum(remaining_micro_usd) filter(where bucket in ('included','promotional','adjustment')),0)
    +coalesce(sum(remaining_micro_usd) filter(where bucket='topup'),0)
  into v_available_lots from public.genie_wallet_lots
  where user_id=p_user_id and remaining_micro_usd>0 and (expires_at is null or expires_at>v_now)
    and bucket in ('included','topup','promotional','adjustment');
  if coalesce(v_available_lots,0)<p_max_cost_micro_usd then
    return jsonb_build_object('allowed',false,'reason','insufficient_ai_balance','available_micro_usd',coalesce(v_available_lots,0),'required_micro_usd',p_max_cost_micro_usd);
  end if;
  v_remaining:=p_max_cost_micro_usd;
  for v_lot in select id,bucket,remaining_micro_usd from public.genie_wallet_lots
    where user_id=p_user_id and remaining_micro_usd>0 and (expires_at is null or expires_at>v_now)
      and bucket in ('included','topup','promotional','adjustment')
    order by case when bucket in ('included','promotional','adjustment') then 0 else 1 end,expires_at asc nulls last,created_at asc for update
  loop
    exit when v_remaining<=0;
    declare
      v_take bigint:=least(v_remaining,v_lot.remaining_micro_usd);
      v_account_bucket text:=case when v_lot.bucket='topup' then 'topup' else 'included' end;
    begin
      update public.genie_wallet_lots set remaining_micro_usd=remaining_micro_usd-v_take where id=v_lot.id;
      v_allocations:=v_allocations||jsonb_build_array(jsonb_build_object('lot_id',v_lot.id,'bucket',v_lot.bucket,'account_bucket',v_account_bucket,'amount_micro_usd',v_take));
      if v_account_bucket='topup' then v_topup:=v_topup+v_take; else v_included:=v_included+v_take; end if;
      insert into public.genie_wallet_ledger(user_id,lot_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
      values(p_user_id,v_lot.id,'reserve',v_lot.bucket,-v_take,'reserve:'||p_user_id::text||':'||p_idempotency_key||':'||v_lot.id::text,
        jsonb_build_object('feature',p_feature,'reservation_key',p_idempotency_key));
      v_remaining:=v_remaining-v_take;
    end;
  end loop;
  update public.genie_wallet_accounts set included_balance_micro_usd=included_balance_micro_usd-v_included,
    topup_balance_micro_usd=topup_balance_micro_usd-v_topup,updated_at=v_now where user_id=p_user_id;
  insert into public.genie_ai_usage_reservations(user_id,idempotency_key,feature,estimated_cost_micro_usd,reserved_cost_micro_usd,
    status,expires_at,reserved_lots,is_free_user,company_budget_reserved_micro_usd)
  values(p_user_id,p_idempotency_key,p_feature,p_max_cost_micro_usd,p_max_cost_micro_usd,'reserved',v_expires_at,v_allocations,
    v_is_free,case when v_is_free then p_max_cost_micro_usd else 0 end) returning id into v_reservation_id;
  if v_is_free then
    update public.genie_company_ai_budget set free_user_monthly_reserved_micro_usd=free_user_monthly_reserved_micro_usd+p_max_cost_micro_usd,
      updated_at=v_now where singleton_id=1;
  end if;
  return jsonb_build_object('allowed',true,'duplicate',false,'reservation_id',v_reservation_id,'reserved_micro_usd',p_max_cost_micro_usd,
    'expires_at',v_expires_at,'plan_code',v_plan_code,'is_free_user',v_is_free);
end;
$function$;
revoke all on function public.genie_reserve_ai_usage(uuid,text,text,bigint,integer) from public,anon,authenticated;
grant execute on function public.genie_reserve_ai_usage(uuid,text,text,bigint,integer) to service_role;
