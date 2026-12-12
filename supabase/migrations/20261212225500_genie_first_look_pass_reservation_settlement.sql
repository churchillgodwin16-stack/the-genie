alter table public.genie_ai_usage_reservations
  add column if not exists first_look_pass_entitlement_id uuid,
  add column if not exists reserved_pass_micro_usd bigint not null default 0;
alter table public.genie_ai_usage_reservations
  add constraint genie_ai_usage_reservations_pass_entitlement_fkey
    foreign key (first_look_pass_entitlement_id) references public.genie_first_look_pass_entitlements(id) on delete restrict,
  add constraint genie_ai_usage_reservations_reserved_pass_nonnegative check (reserved_pass_micro_usd>=0);
create unique index if not exists genie_one_open_reservation_per_first_look_pass
  on public.genie_ai_usage_reservations(first_look_pass_entitlement_id)
  where first_look_pass_entitlement_id is not null and status='reserved';

alter table public.genie_first_look_pass_entitlements
  add column if not exists feature_scope text[] not null default array['realtime_voice','realtime_camera']::text[];
alter table public.genie_first_look_pass_entitlements
  drop constraint if exists genie_first_look_pass_entitlements_feature_scope_check;
alter table public.genie_first_look_pass_entitlements
  add constraint genie_first_look_pass_entitlements_feature_scope_check
  check (cardinality(feature_scope) between 1 and 2 and feature_scope <@ array['realtime_voice','realtime_camera']::text[]);

create table if not exists public.genie_first_look_pass_usage_ledger (
  id uuid primary key default gen_random_uuid(),
  entitlement_id uuid not null references public.genie_first_look_pass_entitlements(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  payment_order_id uuid not null references public.genie_payment_orders(id) on delete restrict,
  reservation_id uuid references public.genie_ai_usage_reservations(id) on delete set null,
  entry_type text not null check (entry_type in ('grant','reserve','settle','release','revoke')),
  amount_micro_usd bigint not null default 0,
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.genie_first_look_pass_usage_ledger enable row level security;
revoke all on public.genie_first_look_pass_usage_ledger from public,anon,authenticated;
grant select,insert on public.genie_first_look_pass_usage_ledger to service_role;
drop trigger if exists genie_first_look_pass_ledger_immutable on public.genie_first_look_pass_usage_ledger;
create trigger genie_first_look_pass_ledger_immutable
before update or delete on public.genie_first_look_pass_usage_ledger
for each row execute function public.prevent_genie_wallet_ledger_mutation();

create or replace function public.genie_reserve_first_look_pass_usage(
  p_user_id uuid,p_idempotency_key text,p_feature text,p_reservation_ttl_seconds integer default 900
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_control record; v_entitlement public.genie_first_look_pass_entitlements%rowtype;
  v_existing public.genie_ai_usage_reservations%rowtype; v_emergency_stop boolean;
  v_reserved bigint; v_max_duration integer; v_now timestamptz:=pg_catalog.now();
  v_expires_at timestamptz; v_reservation_id uuid;
begin
  if p_user_id is null or p_idempotency_key is null or pg_catalog.length(pg_catalog.btrim(p_idempotency_key))<8
     or p_feature not in ('realtime_voice','realtime_camera')
     or p_reservation_ttl_seconds is null or p_reservation_ttl_seconds<600 or p_reservation_ttl_seconds>3600 then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','invalid_pass_reservation');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text||':'||p_idempotency_key,0));
  select * into v_existing from public.genie_ai_usage_reservations where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    return pg_catalog.jsonb_build_object('allowed',v_existing.status='reserved','duplicate',true,
      'reservation_id',v_existing.id,'status',v_existing.status,'reserved_micro_usd',v_existing.reserved_cost_micro_usd,'expires_at',v_existing.expires_at);
  end if;
  select wallet_enforcement_enabled,realtime_reservation_cap_micro_usd,realtime_max_duration_seconds,realtime_reservation_ttl_seconds
    into v_control from public.genie_billing_controls where singleton_id=1;
  if not found or v_control.wallet_enforcement_enabled is distinct from true then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','billing_disabled');
  end if;
  if v_control.realtime_reservation_cap_micro_usd is null or v_control.realtime_reservation_cap_micro_usd<=0 then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','realtime_cap_unconfigured');
  end if;
  if p_reservation_ttl_seconds<v_control.realtime_reservation_ttl_seconds then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','reservation_ttl_below_control');
  end if;
  select emergency_stop into v_emergency_stop from public.genie_company_ai_budget where singleton_id=1 for update;
  if coalesce(v_emergency_stop,false) then return pg_catalog.jsonb_build_object('allowed',false,'reason','company_emergency_stop'); end if;
  select * into v_entitlement from public.genie_first_look_pass_entitlements
  where user_id=p_user_id and status='active' and expires_at>v_now and sessions_used<sessions_allowed
  order by created_at asc limit 1 for update;
  if not found then return pg_catalog.jsonb_build_object('allowed',false,'reason','no_active_first_look_pass'); end if;
  if not (p_feature=any(v_entitlement.feature_scope)) then return pg_catalog.jsonb_build_object('allowed',false,'reason','feature_not_included'); end if;
  if v_entitlement.max_cost_micro_usd is null or v_entitlement.max_duration_seconds is null then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','pass_limits_missing');
  end if;
  if exists(select 1 from public.genie_ai_usage_reservations where first_look_pass_entitlement_id=v_entitlement.id and status='reserved') then
    return pg_catalog.jsonb_build_object('allowed',false,'reason','first_look_pass_already_in_use');
  end if;
  v_reserved:=least(v_control.realtime_reservation_cap_micro_usd,v_entitlement.max_cost_micro_usd);
  v_max_duration:=least(v_control.realtime_max_duration_seconds,v_entitlement.max_duration_seconds);
  if v_reserved<=0 or v_max_duration<30 then return pg_catalog.jsonb_build_object('allowed',false,'reason','pass_limits_invalid'); end if;
  v_expires_at:=v_now+pg_catalog.make_interval(secs=>p_reservation_ttl_seconds);
  update public.genie_first_look_pass_entitlements set sessions_used=sessions_used+1 where id=v_entitlement.id;
  insert into public.genie_ai_usage_reservations(
    user_id,idempotency_key,feature,estimated_cost_micro_usd,reserved_cost_micro_usd,status,expires_at,
    reserved_lots,is_free_user,company_budget_reserved_micro_usd,first_look_pass_entitlement_id,reserved_pass_micro_usd
  ) values(p_user_id,p_idempotency_key,p_feature,v_reserved,v_reserved,'reserved',v_expires_at,'[]'::jsonb,false,0,v_entitlement.id,v_reserved)
  returning id into v_reservation_id;
  insert into public.genie_first_look_pass_usage_ledger(
    entitlement_id,user_id,payment_order_id,reservation_id,entry_type,amount_micro_usd,idempotency_key,metadata
  ) values(v_entitlement.id,p_user_id,v_entitlement.payment_order_id,v_reservation_id,'reserve',0,
    'reserve:'||v_reservation_id::text,
    pg_catalog.jsonb_build_object('reserved_micro_usd',v_reserved,'max_duration_seconds',v_max_duration,'feature',p_feature));
  return pg_catalog.jsonb_build_object('allowed',true,'duplicate',false,'reservation_id',v_reservation_id,
    'reserved_micro_usd',v_reserved,'expires_at',v_expires_at,'max_duration_seconds',v_max_duration,
    'entitlement_id',v_entitlement.id,'pass_session',true);
end;
$function$;
revoke all on function public.genie_reserve_first_look_pass_usage(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.genie_reserve_first_look_pass_usage(uuid,text,text,integer) to service_role;

-- Pass-aware settlement, release, grant and revocation function replacements are
-- defined in the immediately following migration 20261212225600_genie_first_look_pass_settlement_branches.sql.
