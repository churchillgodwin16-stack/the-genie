-- Require the room owner to approve the next Chess player before handover.
create or replace function public.approve_genie_chess_next_queue(
  p_match_id uuid,
  p_queue_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_match public.genie_chess_matches%rowtype;
  v_request public.genie_chess_next_queue%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to approve the next Chess player.';
  end if;

  select * into v_match
  from public.genie_chess_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'The Chess match could not be found.';
  end if;
  if v_match.created_by <> v_user then
    raise exception 'Only the room owner can approve the next player.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_match.conversation_id::text || ':next-game', 0)
  );

  select * into v_request
  from public.genie_chess_next_queue
  where id = p_queue_id
    and conversation_id = v_match.conversation_id
  for update;

  if not found then
    raise exception 'That request is not in this Chess room.';
  end if;
  if v_request.status = 'called' then
    return true;
  end if;
  if v_request.status <> 'queued' then
    raise exception 'That play-next request is no longer waiting.';
  end if;

  if not exists (
    select 1 from public.conversation_members m
    where m.conversation_id = v_match.conversation_id
      and m.user_id = v_request.user_id
      and m.member_role = 'spectator'
      and m.left_at is null
  ) then
    raise exception 'That person is no longer watching this room.';
  end if;

  if exists (
    select 1 from public.genie_chess_next_queue q
    where q.conversation_id = v_match.conversation_id
      and q.status = 'called'
      and q.id <> v_request.id
  ) then
    raise exception 'A next player has already been approved for this room.';
  end if;

  update public.genie_chess_next_queue
  set status = 'called',
      called_at = pg_catalog.clock_timestamp()
  where id = v_request.id;

  return true;
end;
$function$;

-- A new match is created only for the request already approved by the owner.
create or replace function public.advance_genie_chess_next_queue(p_finished_match_id uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_match public.genie_chess_matches%rowtype;
  v_next public.genie_chess_next_queue%rowtype;
  v_previous_opponent uuid;
  v_host_kind text := 'human';
  v_next_match_id uuid;
begin
  if v_user is null then raise exception 'Sign in to advance the Chess queue.'; end if;

  select * into v_match
  from public.genie_chess_matches
  where id = p_finished_match_id
  for update;

  if not found then raise exception 'The finished Chess match could not be found.'; end if;
  if v_match.created_by <> v_user then
    raise exception 'Only the room creator can advance the next Chess player.';
  end if;
  if v_match.status = 'active' then
    raise exception 'The current Chess game must finish before the next player is called.';
  end if;
  if v_match.next_match_id is not null then return v_match.next_match_id; end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_match.conversation_id::text || ':next-game', 0)
  );

  select * into v_match
  from public.genie_chess_matches
  where id = p_finished_match_id
  for update;

  if v_match.next_match_id is not null then return v_match.next_match_id; end if;

  select q.* into v_next
  from public.genie_chess_next_queue q
  where q.conversation_id = v_match.conversation_id
    and q.status = 'called'
    and exists (
      select 1 from public.conversation_members m
      where m.conversation_id = q.conversation_id
        and m.user_id = q.user_id
        and m.member_role = 'spectator'
        and m.left_at is null
    )
  order by q.called_at asc nulls last, q.requested_at asc, q.id asc
  limit 1
  for update skip locked;

  if not found then return null; end if;

  v_previous_opponent := case
    when v_match.player_white_id = v_user then v_match.player_black_id
    else v_match.player_white_id
  end;

  select coalesce(game_player_kind,'human') into v_host_kind
  from public.conversation_members
  where conversation_id = v_match.conversation_id and user_id = v_user;

  update public.conversation_members
  set member_role='spectator', game_player_kind=null
  where conversation_id=v_match.conversation_id
    and user_id=v_previous_opponent
    and user_id<>v_user;

  update public.conversation_members
  set member_role='participant', game_player_kind=null
  where conversation_id=v_match.conversation_id
    and user_id=v_next.user_id;

  update public.genie_chess_next_queue
  set status='served', called_at=pg_catalog.clock_timestamp()
  where id=v_next.id;

  insert into public.genie_chess_matches (
    conversation_id,created_by,player_white_id,player_black_id,next_player_id,
    status,fen,pgn,ply,move_history,player_white_kind,player_black_kind,
    time_control_seconds,increment_seconds,white_time_ms,black_time_ms,last_move_at
  ) values (
    v_match.conversation_id,v_user,v_user,v_next.user_id,v_user,
    'active','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1','',0,'[]'::jsonb,
    v_host_kind,'human',v_match.time_control_seconds,v_match.increment_seconds,
    v_match.time_control_seconds*1000,v_match.time_control_seconds*1000,pg_catalog.clock_timestamp()
  ) returning id into v_next_match_id;

  update public.genie_chess_matches
  set next_match_id=v_next_match_id,updated_at=pg_catalog.now()
  where id=p_finished_match_id;

  return v_next_match_id;
end;
$function$;

revoke all on function public.approve_genie_chess_next_queue(uuid, uuid) from public, anon;
grant execute on function public.approve_genie_chess_next_queue(uuid, uuid) to authenticated;
revoke all on function public.advance_genie_chess_next_queue(uuid) from public, anon;
grant execute on function public.advance_genie_chess_next_queue(uuid) to authenticated;
