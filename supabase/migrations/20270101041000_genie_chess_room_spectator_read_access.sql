-- Allow authenticated members of a shared room to watch its Chess match.
-- Only the two selected players can make moves or use match-control RPCs;
-- those RPCs continue to enforce participant identity and turn ownership.
drop policy if exists "Chess participants can read their room match" on public.genie_chess_matches;

create policy "Shared room members can watch chess matches"
on public.genie_chess_matches
for select
to authenticated
using ((select private.is_genie_conversation_member(conversation_id)));
