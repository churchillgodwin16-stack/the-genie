CREATE OR REPLACE FUNCTION public.genie_billing_admin_summary(p_from timestamp with time zone DEFAULT date_trunc('month'::text, now()), p_to timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_revenue jsonb; v_cost_by_feature jsonb; v_cost_by_model jsonb; v_top_users jsonb; v_realtime_health jsonb;
  v_pass_summary jsonb; v_pass_revenue jsonb;
  v_plan_spend_caps jsonb; v_billing_controls jsonb;
  v_actual_ai_cost numeric; v_estimated_ai_cost numeric; v_unknown_usage bigint;
  v_payment_events bigint; v_pending_orders bigint; v_paid_orders bigint;
  v_active_subscriptions bigint; v_open_reservations bigint; v_reserved_micro bigint;
  v_absorbed_micro bigint; v_wallet_balance_micro bigint; v_free_spend_micro bigint; v_free_cap_micro bigint;
begin
  if p_from is null or p_to is null or p_to<=p_from then raise exception 'Invalid reporting window.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'currency',x.currency,'gross_payments_minor',x.gross_minor,'refunds_minor',x.refund_minor,
    'chargebacks_minor',x.chargeback_minor,'net_collected_minor',x.gross_minor-x.refund_minor-x.chargeback_minor,
    'processor_fees_minor',x.fee_minor,'taxes_minor',x.tax_minor,
    'net_after_fees_and_tax_minor',x.gross_minor-x.refund_minor-x.chargeback_minor-x.fee_minor-x.tax_minor
  ) order by x.currency),'[]'::jsonb) into v_revenue
  from (
    select e.currency,
      coalesce(sum(e.amount_minor) filter(where e.event_type in ('payment_succeeded','subscription_payment_succeeded','topup_payment_succeeded','first_look_pass_payment_succeeded')),0)::bigint gross_minor,
      coalesce(sum(e.amount_minor) filter(where e.event_type='refund_succeeded'),0)::bigint refund_minor,
      coalesce(sum(e.amount_minor) filter(where e.event_type='chargeback_debited'),0)::bigint chargeback_minor,
      coalesce(sum(e.fee_minor) filter(where e.event_type in ('payment_succeeded','subscription_payment_succeeded','topup_payment_succeeded','first_look_pass_payment_succeeded','chargeback_debited')),0)::bigint fee_minor,
      coalesce(sum(e.tax_minor) filter(where e.event_type in ('payment_succeeded','subscription_payment_succeeded','topup_payment_succeeded','first_look_pass_payment_succeeded')),0)::bigint tax_minor
    from public.genie_payment_events e
    where e.received_at>=p_from and e.received_at<p_to and e.signature_valid=true and e.verified_at is not null and e.event_status='succeeded'
    group by e.currency
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('feature',x.feature,'actual_cost_usd',x.actual_cost_usd,
    'estimated_cost_usd',x.estimated_cost_usd,'events',x.events) order by x.actual_cost_usd+x.estimated_cost_usd desc),'[]'::jsonb)
  into v_cost_by_feature
  from (
    select e.feature,
      coalesce(sum(e.actual_cost_micro_usd) filter(where e.actual_cost_micro_usd is not null),0)::numeric/1000000 actual_cost_usd,
      coalesce(sum(e.estimated_cost_usd) filter(where e.actual_cost_micro_usd is null),0)::numeric estimated_cost_usd,
      count(*)::bigint events
    from public.genie_ai_usage_events e where e.created_at>=p_from and e.created_at<p_to and coalesce(e.raw_usage->>'event','')<>'session_start'
      and e.accounting_source in ('provider_response','provider_sideband')
      and e.billing_status in ('estimated','confirmed','reconciled') group by e.feature
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('model',x.model,'actual_cost_usd',x.actual_cost_usd,
    'estimated_cost_usd',x.estimated_cost_usd,'events',x.events) order by x.actual_cost_usd+x.estimated_cost_usd desc),'[]'::jsonb)
  into v_cost_by_model
  from (
    select e.model,
      coalesce(sum(e.actual_cost_micro_usd) filter(where e.actual_cost_micro_usd is not null),0)::numeric/1000000 actual_cost_usd,
      coalesce(sum(e.estimated_cost_usd) filter(where e.actual_cost_micro_usd is null),0)::numeric estimated_cost_usd,
      count(*)::bigint events
    from public.genie_ai_usage_events e where e.created_at>=p_from and e.created_at<p_to and coalesce(e.raw_usage->>'event','')<>'session_start'
      and e.accounting_source in ('provider_response','provider_sideband')
      and e.billing_status in ('estimated','confirmed','reconciled') group by e.model
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('user_id',x.user_id,'actual_cost_usd',x.actual_cost_usd,
    'estimated_cost_usd',x.estimated_cost_usd,'events',x.events) order by x.actual_cost_usd+x.estimated_cost_usd desc),'[]'::jsonb)
  into v_top_users
  from (
    select e.user_id,
      coalesce(sum(e.actual_cost_micro_usd) filter(where e.actual_cost_micro_usd is not null),0)::numeric/1000000 actual_cost_usd,
      coalesce(sum(e.estimated_cost_usd) filter(where e.actual_cost_micro_usd is null),0)::numeric estimated_cost_usd,
      count(*)::bigint events
    from public.genie_ai_usage_events e
    where e.created_at>=p_from and e.created_at<p_to
      and coalesce(e.raw_usage->>'event','')<>'session_start'
      and e.accounting_source in ('provider_response','provider_sideband')
      and e.billing_status in ('estimated','confirmed','reconciled')
    group by e.user_id
    order by (coalesce(sum(e.actual_cost_micro_usd) filter(where e.actual_cost_micro_usd is not null),0)::numeric/1000000
      + coalesce(sum(e.estimated_cost_usd) filter(where e.actual_cost_micro_usd is null),0)::numeric) desc
    limit 20
  ) x;

  select jsonb_build_object(
    'granted',(select count(*) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to),
    'active',(select count(*) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to and e.status='active'),
    'consumed',(select count(*) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to and e.status='consumed'),
    'revoked',(select count(*) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to and e.status='revoked'),
    'expired',(select count(*) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to and e.status='expired'),
    'sessions_allowed',(select coalesce(sum(e.sessions_allowed),0) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to),
    'sessions_used',(select coalesce(sum(e.sessions_used),0) from public.genie_first_look_pass_entitlements e where e.created_at>=p_from and e.created_at<p_to),
    'open_reservations',(select count(*) from public.genie_ai_usage_reservations r join public.genie_first_look_pass_entitlements e on e.id=r.first_look_pass_entitlement_id where r.status='reserved' and e.created_at>=p_from and e.created_at<p_to),
    'ai_usage_cost_micro_usd',(select coalesce(sum(r.settled_cost_micro_usd),0) from public.genie_ai_usage_reservations r join public.genie_first_look_pass_entitlements e on e.id=r.first_look_pass_entitlement_id where r.status='settled' and r.settled_at>=p_from and r.settled_at<p_to),
    'company_absorbed_micro_usd',(select coalesce(sum(r.company_absorbed_micro_usd),0) from public.genie_ai_usage_reservations r join public.genie_first_look_pass_entitlements e on e.id=r.first_look_pass_entitlement_id where r.status='settled' and r.settled_at>=p_from and r.settled_at<p_to)
  ) into v_pass_summary;

  select coalesce(jsonb_agg(pg_catalog.jsonb_build_object(
    'currency',x.currency,'gross_payments_minor',x.gross_minor,'refunds_minor',x.refund_minor,
    'chargebacks_minor',x.chargeback_minor,'net_collected_minor',x.gross_minor-x.refund_minor-x.chargeback_minor,
    'processor_fees_minor',x.fee_minor,'taxes_minor',x.tax_minor,
    'net_after_fees_and_tax_minor',x.gross_minor-x.refund_minor-x.chargeback_minor-x.fee_minor-x.tax_minor
  ) order by x.currency),'[]'::jsonb) into v_pass_revenue
  from (
    select o.currency,
      coalesce(sum(e.amount_minor) filter(where e.event_type='first_look_pass_payment_succeeded'),0)::bigint gross_minor,
      coalesce(sum(e.amount_minor) filter(where e.event_type='refund_succeeded'),0)::bigint refund_minor,
      coalesce(sum(e.amount_minor) filter(where e.event_type='chargeback_debited'),0)::bigint chargeback_minor,
      coalesce(sum(e.fee_minor) filter(where e.event_type in ('first_look_pass_payment_succeeded','chargeback_debited')),0)::bigint fee_minor,
      coalesce(sum(e.tax_minor) filter(where e.event_type='first_look_pass_payment_succeeded'),0)::bigint tax_minor
    from public.genie_payment_orders o
    join public.genie_payment_events e on e.order_id=o.id
    where o.order_type='first_look_pass' and e.event_status='succeeded'
      and e.signature_valid=true and e.verified_at is not null
      and e.verified_at>=p_from and e.verified_at<p_to
    group by o.currency
  ) x;

  select jsonb_build_object(
    'active_sessions',count(*) filter(where rs.status in ('issued','attached')),
    'confirmed_closed_sessions',count(*) filter(where rs.finalization_status='confirmed'),
    'unconfirmed_closed_sessions',count(*) filter(where rs.finalization_status='unconfirmed'),
    'setup_failed_sessions',count(*) filter(where rs.status='setup_failed'),
    'monitor_failed_sessions',count(*) filter(where rs.status='monitor_failed')
  )
  into v_realtime_health
  from public.genie_realtime_sessions rs
  where rs.created_at>=p_from and rs.created_at<p_to;

  select
    coalesce(sum(e.actual_cost_micro_usd) filter(where e.accounting_source in ('provider_response','provider_sideband')
      and e.billing_status in ('estimated','confirmed','reconciled')),0)::numeric/1000000,
    coalesce(sum(e.estimated_cost_usd) filter(where e.actual_cost_micro_usd is null
      and e.accounting_source in ('provider_response','provider_sideband')
      and e.billing_status in ('estimated','confirmed','reconciled')),0)::numeric,
    count(*) filter(where coalesce(e.accounting_source,'') not in ('provider_response','provider_sideband')
      or e.billing_status='unverified'
      or (e.actual_cost_micro_usd is null and e.estimated_cost_usd is null))::bigint
  into v_actual_ai_cost,v_estimated_ai_cost,v_unknown_usage
  from public.genie_ai_usage_events e where e.created_at>=p_from and e.created_at<p_to
    and coalesce(e.raw_usage->>'event','')<>'session_start';
  select count(*) into v_payment_events from public.genie_payment_events e
  where e.received_at>=p_from and e.received_at<p_to and e.signature_valid=true and e.verified_at is not null;
  select count(*) filter(where o.status in ('created','pending')),count(*) filter(where o.status in ('paid','partially_refunded'))
  into v_pending_orders,v_paid_orders from public.genie_payment_orders o where o.created_at>=p_from and o.created_at<p_to;
  select count(*) into v_active_subscriptions from public.genie_user_subscriptions s where s.status in ('active','trialing');
  select count(*),coalesce(sum(r.reserved_cost_micro_usd),0) into v_open_reservations,v_reserved_micro
  from public.genie_ai_usage_reservations r where r.status='reserved';
  select coalesce(sum(r.company_absorbed_micro_usd),0) into v_absorbed_micro
  from public.genie_ai_usage_reservations r where r.created_at>=p_from and r.created_at<p_to;
  select coalesce(sum(a.included_balance_micro_usd+a.topup_balance_micro_usd),0) into v_wallet_balance_micro from public.genie_wallet_accounts a;
  select free_user_monthly_spend_micro_usd,free_user_monthly_cap_micro_usd into v_free_spend_micro,v_free_cap_micro
  from public.genie_company_ai_budget where singleton_id=1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'plan_code',p.plan_code,'plan_version',p.plan_version,'display_name',p.display_name,
    'currency',p.currency,'price_minor_units',p.price_minor_units,
    'included_allowance_micro_usd',p.included_allowance_micro_usd,
    'daily_ai_cost_cap_micro_usd',p.daily_ai_cost_cap_micro_usd,
    'monthly_ai_cost_cap_micro_usd',p.monthly_ai_cost_cap_micro_usd,
    'billing_interval',p.billing_interval,'is_active',p.is_active,
    'effective_from',p.effective_from,'effective_to',p.effective_to
  ) order by p.plan_code,p.plan_version),'[]'::jsonb)
  into v_plan_spend_caps
  from public.genie_billing_plans p;

  select jsonb_build_object(
    'wallet_enforcement_enabled',c.wallet_enforcement_enabled,
    'reservation_config_version',c.reservation_config_version,
    'realtime_reservation_cap_micro_usd',c.realtime_reservation_cap_micro_usd,
    'realtime_reservation_ttl_seconds',c.realtime_reservation_ttl_seconds,
    'realtime_max_duration_seconds',c.realtime_max_duration_seconds
  ) into v_billing_controls
  from public.genie_billing_controls c where c.singleton_id=1;
  return jsonb_build_object(
    'window',jsonb_build_object('from',p_from,'to',p_to),
    'verified_payment_revenue_by_currency',v_revenue,'verified_payment_events',v_payment_events,
    'pending_payment_orders',coalesce(v_pending_orders,0),'paid_payment_orders',coalesce(v_paid_orders,0),
    'active_subscriptions',coalesce(v_active_subscriptions,0),
    'ai_cost_usd',jsonb_build_object('actual',coalesce(v_actual_ai_cost,0),'estimated_from_provider_usage',coalesce(v_estimated_ai_cost,0),'unknown_usage_events',coalesce(v_unknown_usage,0)),
    'ai_cost_by_feature',v_cost_by_feature,'ai_cost_by_model',v_cost_by_model,'top_users_by_ai_cost',v_top_users,
    'realtime_session_health',v_realtime_health,
    'first_look_pass_performance',v_pass_summary,
    'first_look_pass_revenue_by_currency',v_pass_revenue,
    'plan_spend_caps',coalesce(v_plan_spend_caps,'[]'::jsonb),
    'billing_controls',coalesce(v_billing_controls,'{}'::jsonb),
    'company_absorbed_overage_usd',coalesce(v_absorbed_micro,0)::numeric/1000000,
    'open_ai_usage_reservations',coalesce(v_open_reservations,0),'open_ai_usage_reservations_usd',coalesce(v_reserved_micro,0)::numeric/1000000,
    'wallet_customer_balances_usd',coalesce(v_wallet_balance_micro,0)::numeric/1000000,
    'free_user_budget_usd',jsonb_build_object('period','current_month','spent',coalesce(v_free_spend_micro,0)::numeric/1000000,'cap',coalesce(v_free_cap_micro,0)::numeric/1000000),
    'profit_calculation_ready',false,
    'profit_note','Revenue remains grouped by currency. Convert to a reporting currency and subtract infrastructure, refunds/chargebacks, support and tax obligations before presenting net profit.'
  );
end;
$function$;
revoke all on function public.genie_billing_admin_summary(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.genie_billing_admin_summary(timestamptz,timestamptz) to service_role;
