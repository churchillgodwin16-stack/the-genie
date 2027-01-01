create or replace function public.claim_genie_chess_timeout(p_match_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_match public.genie_chess_matches%rowtype;
  v_elapsed bigint;
  v_remaining bigint;
  v_result text;
begin
  if v_user is null then raise exception 'Sign in to claim a win on time.'; end if;
  select * into v_match from public.genie_chess_matches where id=p_match_id for update;
  if not found or v_match.status <> 'active' then raise exception 'This match is no longer active.'; end if;
  if not private.is_genie_conversation_member(v_match.conversation_id)
     or v_user not in (v_match.player_white_id,v_match.player_black_id) then
    raise exception 'You are not a player in this match.';
  end if;
  if v_match.time_control_seconds = 0 then raise exception 'This match has no clock.'; end if;
  if v_match.next_player_id = v_user then raise exception 'You cannot claim time while it is your turn.'; end if;
  v_elapsed := greatest(0, floor(extract(epoch from (pg_catalog.clock_timestamp() - v_match.last_move_at)) * 1000)::bigint);
  if v_match.next_player_id = v_match.player_white_id then
    v_remaining := v_match.white_time_ms - v_elapsed;
    v_result := '0-1';
  else
    v_remaining := v_match.black_time_ms - v_elapsed;
    v_result := '1-0';
  end if;
  if v_remaining > 0 then raise exception 'The other player''s clock has not expired.'; end if;
  update public.genie_chess_matches
  set status='completed', result=v_result, next_player_id=null,
      white_time_ms=case when v_match.next_player_id=v_match.player_white_id then 0 else v_match.white_time_ms end,
      black_time_ms=case when v_match.next_player_id=v_match.player_black_id then 0 else v_match.black_time_ms end,
      draw_offer_by=null, updated_at=pg_catalog.now()
  where id=p_match_id;
  return p_match_id;
end;
$function$;
revoke all on function public.claim_genie_chess_timeout(uuid) from public, anon;
grant execute on function public.claim_genie_chess_timeout(uuid) to authenticated;
