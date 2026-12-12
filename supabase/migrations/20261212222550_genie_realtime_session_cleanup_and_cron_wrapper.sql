create or replace function public.genie_cleanup_expired_realtime_sessions(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_cleaned integer := 0;
begin
  if p_limit < 1 or p_limit > 1000 then raise exception 'Cleanup limit must be between 1 and 1000.'; end if;
  with expired as (
    select s.id,s.provider_session_id,s.provider_call_id
    from public.genie_realtime_sessions s
    where s.status='issued' and s.created_at < pg_catalog.now()-interval '10 minutes'
    order by s.created_at for update skip locked limit p_limit
  )
  update public.genie_realtime_sessions s
  set status=case when e.provider_call_id is not null then 'monitor_failed'
                  when e.provider_session_id is not null then 'unverified' else 'setup_failed' end,
      finalization_status='unconfirmed',closed_at=pg_catalog.now(),
      monitor_error=case when e.provider_call_id is not null then 'Provider call was created but the sideband monitor did not attach within ten minutes.'
                         when e.provider_session_id is not null then 'Client secret session was issued but no trusted call registration was received.'
                         else 'Session slot expired before a provider call was created.' end
  from expired e where s.id=e.id;
  get diagnostics v_cleaned=row_count;
  return v_cleaned;
end;
$$;

select cron.schedule('genie-expired-reservation-cleanup','* * * * *','select public.genie_run_scheduled_billing_cleanup();');
