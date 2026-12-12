alter table public.genie_billing_controls
  drop constraint if exists genie_billing_controls_realtime_ttl_check;
alter table public.genie_billing_controls
  add constraint genie_billing_controls_realtime_ttl_check
  check (realtime_reservation_ttl_seconds between 600 and 3600);