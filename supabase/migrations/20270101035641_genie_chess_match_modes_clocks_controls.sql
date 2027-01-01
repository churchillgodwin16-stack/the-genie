alter table public.genie_chess_matches
  add column if not exists player_white_kind text not null default 'human',
  add column if not exists player_black_kind text not null default 'human',
  add column if not exists time_control_seconds integer not null default 600,
  add column if not exists increment_seconds integer not null default 0,
  add column if not exists white_time_ms bigint not null default 600000,
  add column if not exists black_time_ms bigint not null default 600000,
  add column if not exists last_move_at timestamptz not null default now(),
  add column if not exists draw_offer_by uuid references auth.users(id) on delete set null;

alter table public.genie_chess_matches
  drop constraint if exists genie_chess_matches_white_kind_check,
  drop constraint if exists genie_chess_matches_black_kind_check,
  drop constraint if exists genie_chess_matches_time_control_check,
  drop constraint if exists genie_chess_matches_increment_check,
  drop constraint if exists genie_chess_matches_white_time_check,
  drop constraint if exists genie_chess_matches_black_time_check;

alter table public.genie_chess_matches
  add constraint genie_chess_matches_white_kind_check check (player_white_kind in ('human','genie')),
  add constraint genie_chess_matches_black_kind_check check (player_black_kind in ('human','genie')),
  add constraint genie_chess_matches_time_control_check check (time_control_seconds in (0,60,180,300,600,900,1800)),
  add constraint genie_chess_matches_increment_check check (increment_seconds in (0,1,2,3,5,10)),
  add constraint genie_chess_matches_white_time_check check (white_time_ms >= 0),
  add constraint genie_chess_matches_black_time_check check (black_time_ms >= 0);

create or replace function public.create_genie_chess_match_v2(
  p_conversation_id uuid,
  p_my_kind text,
  p_opponent_kind text,
  p_my_color text default 'random',
  p_time_control_seconds integer default 600,
  p_increment_seconds integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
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
  if p_my_kind not in ('human','genie') or p_opponent_kind not in ('human','genie') then
    raise exception 'Choose a human or Genie for each side.';
  end if;
  if p_my_color not in ('white','black','random') then
    raise exception 'Choose White, Black or random sides.';
  end if;
  if p_time_control_seconds not in (0,60,180,300,600,900,1800) then
    raise exception 'Choose a supported chess clock.';
  end if;
  if p_increment_seconds not in (0,1,2,3,5,10) then
    raise exception 'Choose a supported clock increment.';
  end if;
  if not private.is_genie_conversation_member(p_conversation_id) then
    raise exception 'You must be a member of this shared room.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_conversation_id::text, 0));

  select id into v_match_id
  from public.genie_chess_matches
  where conversation_id = p_conversation_id and status = 'active'
  order by created_at desc limit 1;
  if v_match_id is not null then return v_match_id; end if;

  select count(*) into v_member_count
  from public.conversation_members
  where conversation_id = p_conversation_id;
  if v_member_count <> 2 then
    raise exception 'Online Chess needs exactly two people in the shared room. Invite one other CAM ERA account and ask them to join.';
  end if;

  select user_id into v_opponent
  from public.conversation_members
  where conversation_id = p_conversation_id and user_id <> v_user
  limit 1;
  if v_opponent is null then raise exception 'The second player has not joined this room yet.'; end if;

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
    time_control_seconds, increment_seconds, white_time_ms, black_time_ms, last_move_at
  ) values (
    p_conversation_id, v_user, v_white, v_black, v_white,
    'active', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', '',
    v_white_kind, v_black_kind, p_time_control_seconds, p_increment_seconds,
    p_time_control_seconds * 1000, p_time_control_seconds * 1000, pg_catalog.clock_timestamp()
  ) returning id into v_match_id;

  return v_match_id;
end;
$function$;

create or replace function public.make_genie_chess_move_v2(
  p_match_id uuid,
  p_expected_ply integer,
  p_san text,
  p_fen text,
  p_pgn text,
  p_status text,
  p_result text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_match public.genie_chess_matches%rowtype;
  v_elapsed bigint := 0;
  v_white_ms bigint;
  v_black_ms bigint;
  v_mover_is_white boolean;
begin
  if v_user is null then raise exception 'Sign in to make a move.'; end if;
  select * into v_match from public.genie_chess_matches where id = p_match_id for update;
  if not found then raise exception 'This chess match no longer exists.'; end if;
  if not private.is_genie_conversation_member(v_match.conversation_id)
     or v_user not in (v_match.player_white_id, v_match.player_black_id) then
    raise exception 'You are not a player in this match.';
  end if;
  if v_match.status <> 'active' then raise exception 'This match has already ended.'; end if;
  if v_match.next_player_id <> v_user then raise exception 'It is the other player''s turn.'; end if;
  if v_match.ply <> p_expected_ply then raise exception 'The board has changed. Refreshing the latest position.'; end if;

  v_mover_is_white := v_user = v_match.player_white_id;
  v_white_ms := v_match.white_time_ms;
  v_black_ms := v_match.black_time_ms;
  if v_match.time_control_seconds > 0 then
    v_elapsed := greatest(0, floor(extract(epoch from (pg_catalog.clock_timestamp() - v_match.last_move_at)) * 1000)::bigint);
    if v_mover_is_white then
      v_white_ms := greatest(0, v_white_ms - v_elapsed);
      if v_white_ms = 0 then
        update public.genie_chess_matches set status='completed', result='0-1', next_player_id=null,
          white_time_ms=0, black_time_ms=v_black_ms, draw_offer_by=null, updated_at=pg_catalog.now()
        where id=p_match_id;
        return p_match_id;
      end if;
      v_white_ms := v_white_ms + (v_match.increment_seconds * 1000);
    else
      v_black_ms := greatest(0, v_black_ms - v_elapsed);
      if v_black_ms = 0 then
        update public.genie_chess_matches set status='completed', result='1-0', next_player_id=null,
          white_time_ms=v_white_ms, black_time_ms=0, draw_offer_by=null, updated_at=pg_catalog.now()
        where id=p_match_id;
        return p_match_id;
      end if;
      v_black_ms := v_black_ms + (v_match.increment_seconds * 1000);
    end if;
  end if;

  perform public.make_genie_chess_move(
    p_match_id, p_expected_ply, p_san, p_fen, p_pgn, p_status, p_result
  );

  update public.genie_chess_matches
  set white_time_ms=v_white_ms, black_time_ms=v_black_ms,
      last_move_at=pg_catalog.clock_timestamp(), draw_offer_by=null
  where id=p_match_id;

  return p_match_id;
end;
$function$;

create or replace function public.resign_genie_chess_match(p_match_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_match public.genie_chess_matches%rowtype;
begin
  if v_user is null then raise exception 'Sign in to resign.'; end if;
  select * into v_match from public.genie_chess_matches where id=p_match_id for update;
  if not found or v_match.status <> 'active' then raise exception 'This match is no longer active.'; end if;
  if not private.is_genie_conversation_member(v_match.conversation_id)
     or v_user not in (v_match.player_white_id,v_match.player_black_id) then
    raise exception 'You are not a player in this match.';
  end if;
  update public.genie_chess_matches
  set status='completed',
      result=case when v_user=v_match.player_white_id then '0-1' else '1-0' end,
      next_player_id=null, draw_offer_by=null, updated_at=pg_catalog.now()
  where id=p_match_id;
  return p_match_id;
end;
$function$;

create or replace function public.offer_genie_chess_draw(p_match_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_match public.genie_chess_matches%rowtype;
begin
  if v_user is null then raise exception 'Sign in to offer a draw.'; end if;
  select * into v_match from public.genie_chess_matches where id=p_match_id for update;
  if not found or v_match.status <> 'active' then raise exception 'This match is no longer active.'; end if;
  if not private.is_genie_conversation_member(v_match.conversation_id)
     or v_user not in (v_match.player_white_id,v_match.player_black_id) then
    raise exception 'You are not a player in this match.';
  end if;
  update public.genie_chess_matches set draw_offer_by=v_user, updated_at=pg_catalog.now() where id=p_match_id;
  return p_match_id;
end;
$function$;

create or replace function public.respond_genie_chess_draw(p_match_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_match public.genie_chess_matches%rowtype;
begin
  if v_user is null then raise exception 'Sign in to respond to a draw offer.'; end if;
  select * into v_match from public.genie_chess_matches where id=p_match_id for update;
  if not found or v_match.status <> 'active' then raise exception 'This match is no longer active.'; end if;
  if not private.is_genie_conversation_member(v_match.conversation_id)
     or v_user not in (v_match.player_white_id,v_match.player_black_id) then
    raise exception 'You are not a player in this match.';
  end if;
  if v_match.draw_offer_by is null or v_match.draw_offer_by = v_user then
    raise exception 'There is no draw offer from the other player.';
  end if;
  if p_accept then
    update public.genie_chess_matches set status='draw',result='1/2-1/2',
      next_player_id=null,draw_offer_by=null,updated_at=pg_catalog.now() where id=p_match_id;
  else
    update public.genie_chess_matches set draw_offer_by=null,updated_at=pg_catalog.now() where id=p_match_id;
  end if;
  return p_match_id;
end;
$function$;

revoke all on function public.create_genie_chess_match_v2(uuid,text,text,text,integer,integer) from public, anon;
revoke all on function public.make_genie_chess_move_v2(uuid,integer,text,text,text,text,text) from public, anon;
revoke all on function public.resign_genie_chess_match(uuid) from public, anon;
revoke all on function public.offer_genie_chess_draw(uuid) from public, anon;
revoke all on function public.respond_genie_chess_draw(uuid,boolean) from public, anon;
grant execute on function public.create_genie_chess_match_v2(uuid,text,text,text,integer,integer) to authenticated;
grant execute on function public.make_genie_chess_move_v2(uuid,integer,text,text,text,text,text) to authenticated;
grant execute on function public.resign_genie_chess_match(uuid) to authenticated;
grant execute on function public.offer_genie_chess_draw(uuid) to authenticated;
grant execute on function public.respond_genie_chess_draw(uuid,boolean) to authenticated;
