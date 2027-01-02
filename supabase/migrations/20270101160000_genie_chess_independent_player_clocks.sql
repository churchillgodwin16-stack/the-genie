alter table public.conversation_members
  add column if not exists game_clock_seconds integer;

alter table public.conversation_members
  drop constraint if exists conversation_members_game_clock_seconds_check;
alter table public.conversation_members
  add constraint conversation_members_game_clock_seconds_check
  check (game_clock_seconds is null or game_clock_seconds between 60 and 10800);

alter table public.genie_chess_matches
  add column if not exists white_initial_time_ms bigint not null default 600000,
  add column if not exists black_initial_time_ms bigint not null default 600000;

alter table public.genie_chess_matches
  drop constraint if exists genie_chess_matches_white_initial_time_check,
  drop constraint if exists genie_chess_matches_black_initial_time_check;
alter table public.genie_chess_matches
  add constraint genie_chess_matches_white_initial_time_check check (white_initial_time_ms between 60000 and 10800000),
  add constraint genie_chess_matches_black_initial_time_check check (black_initial_time_ms between 60000 and 10800000);

create or replace function public.set_genie_chess_room_clock(
  p_conversation_id uuid,
  p_minutes integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_role text;
  v_seconds integer;
begin
  if v_user is null then raise exception 'Sign in to set your Chess clock.'; end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 180 then
    raise exception 'Choose a time between 1 and 180 minutes.';
  end if;
  if not private.is_genie_conversation_member(p_conversation_id) then
    raise exception 'You must be a member of this shared room.';
  end if;
  select member_role into v_role
  from public.conversation_members
  where conversation_id = p_conversation_id and user_id = v_user and left_at is null;
  if v_role is null or v_role = 'spectator' then
    raise exception 'Only a selected player can set a Chess clock.';
  end if;
  v_seconds := p_minutes * 60;
  update public.conversation_members
  set game_clock_seconds = v_seconds
  where conversation_id = p_conversation_id and user_id = v_user;
  return v_seconds;
end;
$function$;

create or replace function public.create_genie_chess_match_v3(
  p_conversation_id uuid,
  p_my_kind text,
  p_opponent_kind text,
  p_my_color text default 'white',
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
  v_white_seconds integer;
  v_black_seconds integer;
begin
  if v_user is null then raise exception 'Sign in to start an online chess match.'; end if;
  if p_my_kind not in ('human','genie') or p_opponent_kind not in ('human','genie') then
    raise exception 'Choose a human or Genie for each side.';
  end if;
  if p_my_color not in ('white','black','random') then raise exception 'Choose White, Black or random sides.'; end if;
  if p_increment_seconds not in (0,1,2,3,5,10) then raise exception 'Choose a supported clock increment.'; end if;
  if not private.is_genie_conversation_member(p_conversation_id) then
    raise exception 'You must be a member of this shared room.';
  end if;
  select created_by into v_room_creator from public.conversations where id = p_conversation_id;
  if v_room_creator is distinct from v_user then
    raise exception 'The person who sent the chess invitation starts the match. Wait for them to begin.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_conversation_id::text, 0));
  select id into v_match_id from public.genie_chess_matches
  where conversation_id = p_conversation_id and status = 'active'
  order by created_at desc limit 1;
  if v_match_id is not null then return v_match_id; end if;

  select count(*) into v_member_count
  from public.conversation_members
  where conversation_id = p_conversation_id and left_at is null and member_role <> 'spectator';
  if v_member_count <> 2 then
    raise exception 'Online Chess needs exactly two selected players in the shared room.';
  end if;

  if p_opponent_user_id is null or p_opponent_user_id = v_user then
    raise exception 'Choose the other player in this room.';
  end if;
  select user_id into v_opponent from public.conversation_members
  where conversation_id = p_conversation_id and user_id = p_opponent_user_id
    and left_at is null and member_role <> 'spectator';
  if v_opponent is null then raise exception 'The selected opponent is not a player in this room.'; end if;

  select game_clock_seconds into v_white_seconds
  from public.conversation_members
  where conversation_id = p_conversation_id and user_id = v_user and left_at is null;
  select game_clock_seconds into v_black_seconds
  from public.conversation_members
  where conversation_id = p_conversation_id and user_id = v_opponent and left_at is null;
  if v_white_seconds is null or v_black_seconds is null then
    raise exception 'Both players must set their own clock before the game can start.';
  end if;
  if v_white_seconds not between 60 and 10800 or v_black_seconds not between 60 and 10800 then
    raise exception 'Each player must choose between 1 and 180 minutes.';
  end if;

  v_my_white := case when p_my_color = 'white' then true
                     when p_my_color = 'black' then false
                     else pg_catalog.random() < 0.5 end;
  v_white := case when v_my_white then v_user else v_opponent end;
  v_black := case when v_my_white then v_opponent else v_user end;
  v_white_kind := case when v_my_white then p_my_kind else p_opponent_kind end;
  v_black_kind := case when v_my_white then p_opponent_kind else p_my_kind end;

  insert into public.genie_chess_matches (
    conversation_id, created_by, player_white_id, player_black_id, next_player_id,
    status, fen, pgn, player_white_kind, player_black_kind,
    time_control_seconds, increment_seconds, white_time_ms, black_time_ms,
    white_initial_time_ms, black_initial_time_ms, last_move_at
  ) values (
    p_conversation_id, v_user, v_white, v_black, v_white,
    'active', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', '',
    v_white_kind, v_black_kind, greatest(v_white_seconds, v_black_seconds), p_increment_seconds,
    v_white_seconds * 1000, v_black_seconds * 1000,
    v_white_seconds * 1000, v_black_seconds * 1000, pg_catalog.clock_timestamp()
  ) returning id into v_match_id;
  return v_match_id;
end;
$function$;

create or replace function public.restart_genie_chess_match(p_match_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_match public.genie_chess_matches%rowtype;
begin
  if v_user is null then raise exception 'Sign in to restart this match.'; end if;
  select * into v_match from public.genie_chess_matches where id = p_match_id for update;
  if not found then raise exception 'This chess match no longer exists.'; end if;
  if not private.is_genie_conversation_member(v_match.conversation_id)
     or v_user not in (v_match.player_white_id, v_match.player_black_id) then
    raise exception 'Only one of the two players can restart this match.';
  end if;
  update public.genie_chess_matches
  set status = 'active',
      fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      pgn = '', ply = 0, move_history = '[]'::jsonb, result = null,
      next_player_id = player_white_id,
      white_time_ms = coalesce(v_match.white_initial_time_ms, v_match.time_control_seconds * 1000),
      black_time_ms = coalesce(v_match.black_initial_time_ms, v_match.time_control_seconds * 1000),
      last_move_at = pg_catalog.clock_timestamp(), draw_offer_by = null,
      restart_count = restart_count + 1, updated_at = pg_catalog.clock_timestamp()
  where id = p_match_id;
  return p_match_id;
end;
$function$;

revoke all on function public.set_genie_chess_room_clock(uuid,integer) from public, anon;
revoke all on function public.create_genie_chess_match_v3(uuid,text,text,text,integer,uuid) from public, anon;
revoke all on function public.restart_genie_chess_match(uuid) from public, anon;
grant execute on function public.set_genie_chess_room_clock(uuid,integer) to authenticated;
grant execute on function public.create_genie_chess_match_v3(uuid,text,text,text,integer,uuid) to authenticated;
grant execute on function public.restart_genie_chess_match(uuid) to authenticated;
