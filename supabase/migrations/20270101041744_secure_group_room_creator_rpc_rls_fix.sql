-- The shared-room creation RPC performs two tightly scoped inserts:
-- one conversation owned by auth.uid(), then that same user's membership row.
-- SECURITY DEFINER makes this atomic creation path work despite the client-facing
-- RLS policies, while the function derives ownership only from the verified JWT.
create or replace function public.create_genie_group_room(p_title text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_room_id uuid;
  v_title text := nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_title, '')), 80), '');
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  insert into public.conversations (created_by, title, is_group)
  values (v_user_id, coalesce(v_title, 'Shared Genie room'), true)
  returning id into v_room_id;

  insert into public.conversation_members (conversation_id, user_id)
  values (v_room_id, v_user_id);

  return v_room_id;
end;
$function$;

revoke all on function public.create_genie_group_room(text) from public, anon;
grant execute on function public.create_genie_group_room(text) to authenticated;
