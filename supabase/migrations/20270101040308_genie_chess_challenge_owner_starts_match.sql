create or replace function public.create_genie_chess_match_v2(
  p_conversation_id uuid,
  p_my_kind text,
  p_opponent_kind text,
  p_my_color text default 'random',
  p_time_control_seconds integer default 600,
  p_increment_seconds integer default 0,
  p_opponent_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_room_creator uuid;
  v_opponent uuid;
  v_match_id uuid;
  v_member_count integer;
  v_my_white boolean;
  v_white uuid;
  v_black uuid;
  v_white_kind text;
  v_black_kind text;
begin
  if v_user is null then raise exception 'Sign in to start an online chess match.'; end if;
  if p_my_kind not in ('human','genie') or p_opponent_kind not in ('human','genie') then raise exception 'Choose a human or Genie for each side.'; end if;
  if p_my_color not in ('white','black','random') then raise exception 'Choose White, Black or random sides.'; end if;
  if p_time_control_seconds not in (0,60,180,300,600,900,1800) then raise exception 'Choose a supported chess clock.'; end if;
  if p_increment_seconds not in (0,1,2,3,5,10) then raise exception 'Choose a supported clock increment.'; end if;
  if not private.is_genie_conversation_member(p_conversation_id) then raise exception 'You must be a member of this shared room.'; end if;
  select created_by into v_room_creator from public.conversations where id=p_conversation_id;
  if v_room_creator is distinct from v_user then
    raise exception 'The person who sent the chess invitation starts the match. Wait for them to choose the players and begin.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_conversation_id::text, 0));
  select id into v_match_id from public.genie_chess_matches where conversation_id=p_conversation_id and status='active' order by created_at desc limit 1;
  if v_match_id is not null then return v_match_id; end if;
  select count(*) into v_member_count from public.conversation_members where conversation_id=p_conversation_id;
  if v_member_count < 2 then raise exception 'Online Chess needs another person in the room. Invite someone and wait for them to join.'; end if;
  if p_opponent_user_id is null then
    if v_member_count <> 2 then raise exception 'Choose the opponent from the room members before starting this match.'; end if;
    select user_id into v_opponent from public.conversation_members where conversation_id=p_conversation_id and user_id<>v_user limit 1;
  else
    if p_opponent_user_id=v_user then raise exception 'Choose another person as your opponent.'; end if;
    select user_id into v_opponent from public.conversation_members where conversation_id=p_conversation_id and user_id=p_opponent_user_id limit 1;
  end if;
  if v_opponent is null then raise exception 'The selected opponent is not a member of this shared room.'; end if;
  v_my_white := case when p_my_color='white' then true when p_my_color='black' then false else pg_catalog.random()<0.5 end;
  v_white := case when v_my_white then v_user else v_opponent end;
  v_black := case when v_my_white then v_opponent else v_user end;
  v_white_kind := case when v_my_white then p_my_kind else p_opponent_kind end;
  v_black_kind := case when v_my_white then p_opponent_kind else p_my_kind end;
  insert into public.genie_chess_matches (
    conversation_id,created_by,player_white_id,player_black_id,next_player_id,status,fen,pgn,
    player_white_kind,player_black_kind,time_control_seconds,increment_seconds,white_time_ms,black_time_ms,last_move_at
  ) values (
    p_conversation_id,v_user,v_white,v_black,v_white,'active',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1','',
    v_white_kind,v_black_kind,p_time_control_seconds,p_increment_seconds,
    p_time_control_seconds*1000,p_time_control_seconds*1000,pg_catalog.clock_timestamp()
  ) returning id into v_match_id;
  return v_match_id;
end;
$function$;
revoke all on function public.create_genie_chess_match_v2(uuid,text,text,text,integer,integer,uuid) from public, anon;
grant execute on function public.create_genie_chess_match_v2(uuid,text,text,text,integer,integer,uuid) to authenticated;
