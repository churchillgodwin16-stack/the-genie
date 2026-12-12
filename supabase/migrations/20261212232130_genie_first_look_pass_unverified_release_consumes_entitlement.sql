CREATE OR REPLACE FUNCTION public.genie_release_ai_reservation(p_reservation_id uuid, p_reason text DEFAULT 'provider_failed'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_res public.genie_ai_usage_reservations%rowtype;
  v_alloc jsonb;
  v_amount bigint;
  v_included bigint:=0;
  v_topup bigint:=0;
  v_pass public.genie_first_look_pass_entitlements%rowtype;
  v_pass_restored boolean:=false;
begin
  select * into v_res from public.genie_ai_usage_reservations where id=p_reservation_id for update;
  if not found then return pg_catalog.jsonb_build_object('released',false,'reason','reservation_not_found'); end if;
  if v_res.status='released' then return pg_catalog.jsonb_build_object('released',true,'duplicate',true); end if;
  if v_res.status<>'reserved' then return pg_catalog.jsonb_build_object('released',false,'reason','reservation_not_open'); end if;

  if v_res.first_look_pass_entitlement_id is not null then
    select * into v_pass from public.genie_first_look_pass_entitlements
      where id=v_res.first_look_pass_entitlement_id for update;
    if found and coalesce(p_reason,'') like 'setup_failed:%'
       and v_pass.status='active' and v_pass.expires_at>pg_catalog.now() and v_pass.sessions_used>0 then
      update public.genie_first_look_pass_entitlements
      set sessions_used=sessions_used-1
      where id=v_pass.id;
      v_pass_restored:=true;
    elsif found and v_pass.status='active' and v_pass.expires_at<=pg_catalog.now() then
      update public.genie_first_look_pass_entitlements set status='expired' where id=v_pass.id;
    elsif found and v_pass.status='active' and v_pass.expires_at>pg_catalog.now() and v_pass.sessions_used>0 then
      update public.genie_first_look_pass_entitlements
      set status='consumed',consumed_at=coalesce(consumed_at,pg_catalog.now())
      where id=v_pass.id;
    end if;
    if found then
      insert into public.genie_first_look_pass_usage_ledger(
        entitlement_id,user_id,payment_order_id,reservation_id,entry_type,amount_micro_usd,idempotency_key,metadata
      ) values(
        v_pass.id,v_res.user_id,v_pass.payment_order_id,v_res.id,'release',0,
        'release:'||v_res.id::text,
        pg_catalog.jsonb_build_object('reason',pg_catalog.left(coalesce(p_reason,'provider_failed'),120),
          'sessions_restored',v_pass_restored,'entitlement_status',v_pass.status,'reserved_micro_usd',v_res.reserved_pass_micro_usd)
      );
    end if;
    update public.genie_ai_usage_reservations set status='released',settled_at=pg_catalog.now() where id=v_res.id;
    return pg_catalog.jsonb_build_object('released',true,'duplicate',false,'pass_session_restored',v_pass_restored);
  end if;

  perform 1 from public.genie_wallet_accounts where user_id=v_res.user_id for update;
  for v_alloc in select value from pg_catalog.jsonb_array_elements(v_res.reserved_lots)
  loop
    v_amount:=(v_alloc->>'amount_micro_usd')::bigint;
    update public.genie_wallet_lots set remaining_micro_usd=remaining_micro_usd+v_amount
    where id=(v_alloc->>'lot_id')::uuid and (expires_at is null or expires_at>pg_catalog.now());
    if found then
      if v_alloc->>'account_bucket'='topup' then v_topup:=v_topup+v_amount; else v_included:=v_included+v_amount; end if;
      insert into public.genie_wallet_ledger(user_id,lot_id,reservation_id,entry_type,bucket,amount_micro_usd,idempotency_key,metadata)
      values(v_res.user_id,(v_alloc->>'lot_id')::uuid,v_res.id,'release',v_alloc->>'bucket',v_amount,
        'release:'||v_res.id::text||':'||(v_alloc->>'lot_id'),
        pg_catalog.jsonb_build_object('reason',pg_catalog.left(coalesce(p_reason,'provider_failed'),120)));
    end if;
  end loop;
  update public.genie_wallet_accounts
  set included_balance_micro_usd=included_balance_micro_usd+v_included,
      topup_balance_micro_usd=topup_balance_micro_usd+v_topup,updated_at=pg_catalog.now()
  where user_id=v_res.user_id;
  if v_res.is_free_user then
    update public.genie_company_ai_budget
    set free_user_monthly_reserved_micro_usd=greatest(0,free_user_monthly_reserved_micro_usd-v_res.company_budget_reserved_micro_usd),
      updated_at=pg_catalog.now()
    where singleton_id=1;
  end if;
  update public.genie_ai_usage_reservations set status='released',settled_at=pg_catalog.now() where id=v_res.id;
  return pg_catalog.jsonb_build_object('released',true,'duplicate',false,'returned_micro_usd',v_included+v_topup);
end;
$function$;
revoke all on function public.genie_release_ai_reservation(uuid,text) from public,anon,authenticated;
grant execute on function public.genie_release_ai_reservation(uuid,text) to service_role;