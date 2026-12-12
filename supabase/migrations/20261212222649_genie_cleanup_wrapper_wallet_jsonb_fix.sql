create or replace function public.genie_run_scheduled_billing_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet jsonb;
  v_realtime integer;
begin
  v_wallet := public.genie_cleanup_expired_ai_reservations(200);
  v_realtime := public.genie_cleanup_expired_realtime_sessions(200);
  return pg_catalog.jsonb_build_object(
    'wallet_reservations_cleanup',v_wallet,
    'realtime_slots_cleaned',v_realtime
  );
end;
$$;
