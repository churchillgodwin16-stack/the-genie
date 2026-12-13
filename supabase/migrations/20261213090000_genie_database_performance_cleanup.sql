-- Improve local update RLS evaluation and remove exact duplicate indexes.
-- The ownership checks remain identical; auth.uid() is evaluated once per statement.
-- Keep the indexes with observed usage and remove only their exact, unused duplicates.

ALTER POLICY "Users can delete their own local updates"
  ON public.local_update_posts
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can edit their own local updates"
  ON public.local_update_posts
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can publish their own local updates"
  ON public.local_update_posts
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- Exact duplicate of conversation_members_user_idx; retain the used index.
DROP INDEX IF EXISTS public.conversation_members_user_conversation_idx;

-- Exact duplicate of friend_requests_recipient_status_idx; retain the used index.
DROP INDEX IF EXISTS public.friend_requests_recipient_status_created_idx;
