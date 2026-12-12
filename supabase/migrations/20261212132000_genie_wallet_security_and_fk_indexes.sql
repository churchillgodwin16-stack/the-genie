create or replace function public.prevent_genie_wallet_ledger_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Genie wallet ledger entries are immutable; write a compensating adjustment instead.';
end;
$$;
revoke all on function public.prevent_genie_wallet_ledger_mutation() from public, anon, authenticated;

create index if not exists genie_user_subscriptions_plan_id_idx
  on public.genie_user_subscriptions(plan_id);
create index if not exists genie_wallet_ledger_lot_id_idx
  on public.genie_wallet_ledger(lot_id);
create index if not exists genie_wallet_ledger_reservation_id_idx
  on public.genie_wallet_ledger(reservation_id);
