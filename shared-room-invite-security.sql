-- Shared-room invitation security patch for THE GENIE.
-- Apply this SQL to the THE GENIE Supabase project before deploying the
-- matching script.js change from genie-live-camera-workspace.

begin;

-- Members can no longer add themselves to arbitrary rooms. The room creator
-- adds the initial host membership; invited members join only through the
-- authenticated response function below.
drop policy if exists "Conversation creator adds members" on public.conversation_members;
create policy "Room creators add room members"
on public.conversation_members
for insert
to authenticated
with check (
  exists (
    select 1
    from public.conversations c
    where c.id = conversation_id
      and c.created_by = (select auth.uid())
      and c.is_group = true
  )
);

-- Invitation recipients may read their invitations, but may not directly
-- rewrite invitation rows or change who invited whom.
drop policy if exists "Invited participants can respond" on public.conversation_invites;
revoke all on table public.conversation_invites from anon, authenticated;
grant select, insert on table public.conversation_invites to authenticated;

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
  v_user_id uuid;
  v_conversation_id uuid;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'You must be signed in to respond to an invitation.';
  end if;

  if p_response is null or p_response not in ('accepted', 'declined') then
    raise exception 'Invalid invitation response.';
  end if;

  update public.conversation_invites
  set status = p_response,
      responded_at = pg_catalog.now()
  where id = p_invite_id
    and invitee_id = v_user_id
    and status = 'pending'
  returning conversation_id into v_conversation_id;

  if v_conversation_id is null then
    raise exception 'This invitation is no longer pending or does not belong to this account.';
  end if;

  if p_response = 'accepted' then
    insert into public.conversation_members (conversation_id, user_id)
    values (v_conversation_id, v_user_id)
    on conflict (conversation_id, user_id) do nothing;
  end if;

  return v_conversation_id;
end;
$function$;

revoke all on function public.respond_to_conversation_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.respond_to_conversation_invite(uuid, text) to authenticated;

commit;
