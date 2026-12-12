-- Read-only verification of private Realtime monitor session storage.
begin;
do $$
declare
  v_rls boolean;
begin
  select c.relrowsecurity into v_rls
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='genie_realtime_sessions';
  if v_rls is distinct from true then
    raise exception 'Realtime session table must have RLS enabled.';
  end if;
  if has_table_privilege('anon','public.genie_realtime_sessions','SELECT')
     or has_table_privilege('authenticated','public.genie_realtime_sessions','SELECT')
     or has_table_privilege('anon','public.genie_realtime_sessions','INSERT')
     or has_table_privilege('authenticated','public.genie_realtime_sessions','INSERT')
     or has_table_privilege('anon','public.genie_realtime_sessions','UPDATE')
     or has_table_privilege('authenticated','public.genie_realtime_sessions','UPDATE') then
    raise exception 'Realtime session table must not be accessible to client roles.';
  end if;
  if not has_table_privilege('service_role','public.genie_realtime_sessions','SELECT')
     or not has_table_privilege('service_role','public.genie_realtime_sessions','INSERT')
     or not has_table_privilege('service_role','public.genie_realtime_sessions','UPDATE') then
    raise exception 'Service role must have required Realtime session privileges.';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='genie_realtime_sessions'
  ) then
    raise exception 'No client-facing policies should exist on Realtime session table.';
  end if;
end $$;
rollback;
