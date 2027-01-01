alter table public.genie_chess_matches add column if not exists restart_count integer not null default 0;
alter table public.genie_chess_matches drop constraint if exists genie_chess_matches_restart_count_check;
alter table public.genie_chess_matches add constraint genie_chess_matches_restart_count_check check (restart_count >= 0);
create or replace function public.restart_genie_chess_match(p_match_id uuid) returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_user uuid := (select auth.uid()); v_match public.genie_chess_matches%rowtype;
begin
 if v_user is null then raise exception 'Sign in to restart this match.'; end if;
 select * into v_match from public.genie_chess_matches where id=p_match_id for update;
 if not found then raise exception 'This chess match no longer exists.'; end if;
 if not private.is_genie_conversation_member(v_match.conversation_id) or v_user not in (v_match.player_white_id,v_match.player_black_id) then raise exception 'Only one of the two players can restart this match.'; end if;
 update public.genie_chess_matches set status='active',fen='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',pgn='',ply=0,move_history='[]'::jsonb,result=null,next_player_id=player_white_id,white_time_ms=time_control_seconds*1000,black_time_ms=time_control_seconds*1000,last_move_at=pg_catalog.clock_timestamp(),draw_offer_by=null,restart_count=restart_count+1,updated_at=pg_catalog.clock_timestamp() where id=p_match_id;
 return p_match_id;
end;$function$;
create or replace function public.set_genie_chess_player_mode(p_match_id uuid,p_kind text) returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_user uuid := (select auth.uid()); v_match public.genie_chess_matches%rowtype;
begin
 if v_user is null then raise exception 'Sign in to change your player mode.'; end if;
 if p_kind not in ('human','genie') then raise exception 'Choose Human or Genie.'; end if;
 select * into v_match from public.genie_chess_matches where id=p_match_id for update;
 if not found or v_match.status<>'active' then raise exception 'Player mode can only be changed during an active match.'; end if;
 if not private.is_genie_conversation_member(v_match.conversation_id) or v_user not in (v_match.player_white_id,v_match.player_black_id) then raise exception 'Only one of the two players can change their own player mode.'; end if;
 if v_user=v_match.player_white_id then update public.genie_chess_matches set player_white_kind=p_kind,updated_at=pg_catalog.clock_timestamp() where id=p_match_id;
 else update public.genie_chess_matches set player_black_kind=p_kind,updated_at=pg_catalog.clock_timestamp() where id=p_match_id; end if;
 return p_match_id;
end;$function$;
revoke all on function public.restart_genie_chess_match(uuid) from public,anon;
revoke all on function public.set_genie_chess_player_mode(uuid,text) from public,anon;
grant execute on function public.restart_genie_chess_match(uuid) to authenticated;
grant execute on function public.set_genie_chess_player_mode(uuid,text) to authenticated;
