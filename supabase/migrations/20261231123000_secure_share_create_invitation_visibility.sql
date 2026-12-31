-- Let intended invitees read only the metadata row for a room they have been invited to.
-- Membership insertion is restricted to room creators; invitation acceptance uses
-- the SECURITY DEFINER respond_to_conversation_invite() RPC.
drop policy if exists "Conversation creator adds members" on public.conversation_members;
create policy "Only room creators add members directly"
on public.conversation_members
for insert to authenticated
with check (
  exists (
    select 1 from public.conversations c
    where c.id = conversation_members.conversation_id
      and c.created_by = auth.uid()
  )
);
create policy "Invite recipients can view invited room details"
on public.conversations
for select to authenticated
using (
  exists (
    select 1 from public.conversation_invites i
    where i.conversation_id = conversations.id
      and i.invitee_id = auth.uid()
      and i.status = 'pending'
  )
);