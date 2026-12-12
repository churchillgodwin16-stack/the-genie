-- Read-only verification of the private billing admin allowlist.
begin;
do $$
declare v_rls boolean; v_count bigint;
begin
  select c.relrowsecurity into v_rls from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='genie_billing_admins';
  if v_rls is distinct from true then raise exception 'Billing admin allowlist RLS is not enabled.'; end if;
  if exists(select 1 from pg_policies where schemaname='public' and tablename='genie_billing_admins') then
    raise exception 'Billing admin allowlist must not have client-facing policies.';
  end if;
  if has_table_privilege('anon','public.genie_billing_admins','SELECT')
     or has_table_privilege('authenticated','public.genie_billing_admins','SELECT')
     or has_table_privilege('anon','public.genie_billing_admins','INSERT')
     or has_table_privilege('authenticated','public.genie_billing_admins','INSERT') then
    raise exception 'Client roles have direct billing admin allowlist access.';
  end if;
  if not has_table_privilege('service_role','public.genie_billing_admins','SELECT')
     or not has_table_privilege('service_role','public.genie_billing_admins','INSERT') then
    raise exception 'Service role lacks billing admin allowlist access.';
  end if;
  if has_function_privilege('anon','public.genie_billing_admin_summary(timestamptz,timestamptz)','EXECUTE')
     or has_function_privilege('authenticated','public.genie_billing_admin_summary(timestamptz,timestamptz)','EXECUTE') then
    raise exception 'Client roles can execute financial summary.';
  end if;
  select count(*) into v_count from public.genie_billing_admins;
  if v_count<>0 then raise exception 'Unexpected admin allowlist entries exist before owner setup.'; end if;
end $$;
rollback;
