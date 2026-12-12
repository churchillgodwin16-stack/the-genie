-- Rollback-only test: billing cannot be enabled until an active free plan has hard caps and a current text price card.
begin;
do $$
declare
  v_blocked boolean:=false;
  v_enabled boolean;
begin
  begin
    update public.genie_billing_controls set wallet_enforcement_enabled=true where singleton_id=1;
  exception when check_violation then
    v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Wallet enforcement enabled without an active, capped free plan.'; end if;

  v_blocked:=false;
  begin
    update public.genie_billing_plans set is_active=true where plan_code='free' and plan_version=1;
  exception when check_violation then
    v_blocked:=true;
  end;
  if not v_blocked then raise exception 'Plan activation succeeded without explicit spend caps.'; end if;

  update public.genie_billing_plans
  set is_active=true,
      price_minor_units=0,
      included_allowance_micro_usd=0,
      daily_ai_cost_cap_micro_usd=100000,
      monthly_ai_cost_cap_micro_usd=500000
  where plan_code='free' and plan_version=1;

  update public.genie_billing_controls set wallet_enforcement_enabled=true where singleton_id=1;
  select wallet_enforcement_enabled into v_enabled from public.genie_billing_controls where singleton_id=1;
  if v_enabled is distinct from true then raise exception 'Wallet enforcement did not enable after all prerequisites were configured.'; end if;
end $$;
rollback;