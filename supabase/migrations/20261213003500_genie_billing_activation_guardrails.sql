-- Prevent accidental activation of plans or wallet enforcement without hard spend caps and a usable text price card.
create or replace function public.genie_guard_billing_plan_activation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_active then
    if new.price_minor_units is null or new.price_minor_units < 0
       or new.included_allowance_micro_usd is null or new.included_allowance_micro_usd < 0
       or new.daily_ai_cost_cap_micro_usd is null or new.daily_ai_cost_cap_micro_usd <= 0
       or new.monthly_ai_cost_cap_micro_usd is null or new.monthly_ai_cost_cap_micro_usd <= 0
       or (new.effective_to is not null and new.effective_to < current_date) then
      raise exception using errcode='23514',
        message='An active Genie plan requires a non-negative price and allowance, positive daily/monthly AI spend caps, and a current effective date.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists genie_guard_billing_plan_activation on public.genie_billing_plans;
create trigger genie_guard_billing_plan_activation
before insert or update of is_active,price_minor_units,included_allowance_micro_usd,
  daily_ai_cost_cap_micro_usd,monthly_ai_cost_cap_micro_usd,effective_to
on public.genie_billing_plans
for each row execute function public.genie_guard_billing_plan_activation();

create or replace function public.genie_guard_wallet_enforcement_activation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active_plans bigint;
  v_missing_caps bigint;
  v_free_plans bigint;
  v_text_prices bigint;
begin
  if new.wallet_enforcement_enabled and not old.wallet_enforcement_enabled then
    select count(*),
      count(*) filter(where price_minor_units is null or price_minor_units < 0
        or included_allowance_micro_usd is null or included_allowance_micro_usd < 0
        or daily_ai_cost_cap_micro_usd is null or daily_ai_cost_cap_micro_usd <= 0
        or monthly_ai_cost_cap_micro_usd is null or monthly_ai_cost_cap_micro_usd <= 0
        or (effective_to is not null and effective_to < current_date)),
      count(*) filter(where plan_code='free')
    into v_active_plans,v_missing_caps,v_free_plans
    from public.genie_billing_plans where is_active;

    if v_active_plans=0 or v_missing_caps>0 or v_free_plans=0 then
      raise exception using errcode='23514',
        message='Wallet enforcement cannot be enabled until at least one valid free plan and fully capped active plans are configured.';
    end if;

    select count(*) into v_text_prices
    from public.genie_ai_model_pricing
    where model='gpt-6.1-terra' and modality='text'
      and effective_from<=current_date and (effective_to is null or effective_to>=current_date)
      and input_usd_per_million is not null and input_usd_per_million>0
      and cached_input_usd_per_million is not null and cached_input_usd_per_million>=0
      and output_usd_per_million is not null and output_usd_per_million>0;

    if v_text_prices<>1 then
      raise exception using errcode='23514',
        message='Wallet enforcement requires exactly one current, complete GPT text pricing row.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists genie_guard_wallet_enforcement_activation on public.genie_billing_controls;
create trigger genie_guard_wallet_enforcement_activation
before update of wallet_enforcement_enabled on public.genie_billing_controls
for each row execute function public.genie_guard_wallet_enforcement_activation();

revoke all on function public.genie_guard_billing_plan_activation() from public, anon, authenticated;
revoke all on function public.genie_guard_wallet_enforcement_activation() from public, anon, authenticated;
grant execute on function public.genie_guard_billing_plan_activation() to service_role;
grant execute on function public.genie_guard_wallet_enforcement_activation() to service_role;
