create table if not exists public.genie_billing_controls (
  singleton_id smallint primary key default 1 check (singleton_id = 1),
  wallet_enforcement_enabled boolean not null default false,
  reservation_config_version text not null default 'draft-1',
  updated_at timestamptz not null default now()
);

insert into public.genie_billing_controls(singleton_id, wallet_enforcement_enabled, reservation_config_version)
values (1, false, 'draft-1')
on conflict (singleton_id) do nothing;

alter table public.genie_billing_controls enable row level security;
revoke all on public.genie_billing_controls from public, anon, authenticated;
grant all on public.genie_billing_controls to service_role;

create or replace function public.genie_cleanup_expired_ai_reservations(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item record;
  v_count integer := 0;
  v_result jsonb;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    return jsonb_build_object('cleaned',0,'reason','invalid_limit');
  end if;

  for v_item in
    select id
    from public.genie_ai_usage_reservations
    where status='reserved' and expires_at <= now()
    order by expires_at asc
    limit p_limit
    for update skip locked
  loop
    v_result := public.genie_release_ai_reservation(v_item.id, 'reservation_expired');
    if coalesce((v_result->>'released')::boolean,false) then
      update public.genie_ai_usage_reservations
      set status='expired'
      where id=v_item.id and status='released';
      v_count := v_count + 1;
    end if;
  end loop;

  return jsonb_build_object('cleaned',v_count);
end;
$function$;

revoke all on function public.genie_cleanup_expired_ai_reservations(integer) from public, anon, authenticated;
grant execute on function public.genie_cleanup_expired_ai_reservations(integer) to service_role;
