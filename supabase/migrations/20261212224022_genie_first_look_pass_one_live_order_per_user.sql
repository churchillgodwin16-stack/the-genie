create unique index if not exists genie_payment_orders_one_live_first_look_pass_per_user
  on public.genie_payment_orders(user_id)
  where order_type='first_look_pass'
    and status in ('created','pending','paid','partially_refunded');
