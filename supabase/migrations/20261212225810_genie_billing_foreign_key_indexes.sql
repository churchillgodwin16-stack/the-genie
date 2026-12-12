create index if not exists genie_billing_admins_created_by_idx
  on public.genie_billing_admins(created_by);
create index if not exists genie_payment_orders_plan_id_idx
  on public.genie_payment_orders(plan_id) where plan_id is not null;
create index if not exists genie_payment_orders_subscription_id_idx
  on public.genie_payment_orders(subscription_id) where subscription_id is not null;
create index if not exists genie_payment_orders_wallet_lot_id_idx
  on public.genie_payment_orders(wallet_lot_id) where wallet_lot_id is not null;
create index if not exists genie_realtime_sessions_reservation_id_idx
  on public.genie_realtime_sessions(reservation_id) where reservation_id is not null;