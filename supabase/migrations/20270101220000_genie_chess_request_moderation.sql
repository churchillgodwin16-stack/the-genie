-- Moderate Chess play requests from the room creator.
alter table public.genie_chess_next_queue drop constraint genie_chess_next_queue_status_check;
alter table public.genie_chess_next_queue add constraint genie_chess_next_queue_status_check
  check (status = any (array['pending','queued','called','served','cancelled','denied']::text[]));

create or replace function public.request_genie_chess_next(p_conversation_id uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid := auth.uid(); v_id uuid; v_status text;
begin
  if v_user is null then raise exception 'Sign in to request the next game.'; end if;
  if not exists (select 1 from public.conversation_members m where m.conversation_id=p_conversation_id and m.user_id=v_user and m.member_role in ('participant','spectator') and m.left_at is null) then
    raise exception 'Only active members of this room can request the next game.';
  end if;
  if exists (select 1 from public.genie_chess_matches cm where cm.conversation_id=p_conversation_id and cm.status='active' and v_user in (cm.player_white_id,cm.player_black_id)) then
    raise exception 'You are already playing in the current Chess match.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_conversation_id::text || ':' || v_user::text,0));
  select id,status into v_id,v_status from public.genie_chess_next_queue where conversation_id=p_conversation_id and user_id=v_user for update;
  if v_id is not null and v_status in ('pending','queued','called') then return v_id; end if;
  insert into public.genie_chess_next_queue(conversation_id,user_id,requested_at,status,called_at)
  values(p_conversation_id,v_user,pg_catalog.clock_timestamp(),'pending',null)
  on conflict(conversation_id,user_id) do update set requested_at=excluded.requested_at,status='pending',called_at=null
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.decide_genie_chess_play_request(p_conversation_id uuid,p_queue_id uuid,p_decision text)
returns text language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid := auth.uid(); v_room_owner uuid; v_request public.genie_chess_next_queue%rowtype;
begin
  if v_user is null then raise exception 'Sign in to manage Chess requests.'; end if;
  if p_decision not in ('accept','queue','deny') then raise exception 'Choose accept, queue, or deny.'; end if;
  select created_by into v_room_owner from public.conversations where id=p_conversation_id;
  if v_room_owner is null or v_room_owner<>v_user then raise exception 'Only the person who created this room can decide play requests.'; end if;
  select * into v_request from public.genie_chess_next_queue where id=p_queue_id and conversation_id=p_conversation_id for update;
  if not found then raise exception 'This request is no longer available.'; end if;
  if not exists(select 1 from public.conversation_members m where m.conversation_id=p_conversation_id and m.user_id=v_request.user_id and m.member_role in ('participant','spectator') and m.left_at is null) then
    raise exception 'This person is no longer an active member of the room.';
  end if;
  if v_request.status not in ('pending','queued','called') then raise exception 'This request has already been handled.'; end if;
  if p_decision='accept' then
    if exists(select 1 from public.genie_chess_next_queue q where q.conversation_id=p_conversation_id and q.status='called' and q.id<>p_queue_id) then
      raise exception 'Another player has already been approved for the next game.';
    end if;
    update public.genie_chess_next_queue set status='called',called_at=pg_catalog.clock_timestamp() where id=p_queue_id;
    return 'called';
  elsif p_decision='queue' then
    update public.genie_chess_next_queue set status='queued',called_at=null where id=p_queue_id;
    return 'queued';
  else
    update public.genie_chess_next_queue set status='denied',called_at=null where id=p_queue_id;
    return 'denied';
  end if;
end;
$function$;

revoke all on function public.decide_genie_chess_play_request(uuid,uuid,text) from public, anon;
grant execute on function public.decide_genie_chess_play_request(uuid,uuid,text) to authenticated;

drop policy if exists "Users can leave their Chess next queue request" on public.genie_chess_next_queue;
create policy "Users can leave their Chess next queue request"
on public.genie_chess_next_queue for delete to authenticated
using (user_id = (select auth.uid()) and status in ('pending','queued'));
