create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

select cron.schedule(
  'genie-expired-reservation-cleanup',
  '* * * * *',
  'select public.genie_cleanup_expired_ai_reservations(200);'
);
