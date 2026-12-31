-- Atomically respond to a Share & Create room invitation.
-- The invitee is the only caller allowed to accept or decline their invitation.
create or replace function public.respond_to_conversation_invite(
  p_invite_id uuid,
  p_response text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_invite public.conversation_invites%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.';
  end if;

  if p_response is null or p_response not in ('accepted', 'declined') then
    raise exception 'Response must be accepted or declined.';
  end if;

  select *
    into v_invite
    from public.conversation_invites
   where id = p_invite_id
   for update;

  if not found then
    raise exception 'Invitation not found.';
  end if;

  if v_invite.invitee_id <> auth.uid() then
    raise exception 'You are not the recipient of this invitation.';
  end if;

  -- Make retries safe if the client did not receive the first response.
  if v_invite.status = p_response then
    if p_response = 'accepted' then
      insert into public.conversation_members (conversation_id, user_id)
      values (v_invite.conversation_id, auth.uid())
      on conflict (conversation_id, user_id) do nothing;
    end if;
    return v_invite.conversation_id;
  end if;

  if v_invite.status <> 'pending' then
    raise exception 'This invitation has already been answered.';
  end if;

  update public.conversation_invites
     set status = p_response,
         responded_at = pg_catalog.now()
   where id = p_invite_id;

  if p_response = 'accepted' then
    insert into public.conversation_members (conversation_id, user_id)
    values (v_invite.conversation_id, auth.uid())
    on conflict (conversation_id, user_id) do nothing;
  end if;

  return v_invite.conversation_id;
end;
$function$;

revoke all on function public.respond_to_conversation_invite(uuid, text) from public, anon;
grant execute on function public.respond_to_conversation_invite(uuid, text) to authenticated;

comment on function public.respond_to_conversation_invite(uuid, text)
  is 'Atomically accepts or declines a pending group-room invitation for its intended recipient.';
