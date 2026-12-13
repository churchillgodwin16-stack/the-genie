-- Consolidate overlapping SELECT policies without changing intended access.
-- Conversation readers remain creators OR members.
-- Public profile visibility remains public; private contact values remain owner-only.
-- Owner write permissions are split into command-specific policies.

-- Conversations: replace two equivalent permissive SELECT policies with one OR policy.
DROP POLICY IF EXISTS "Creators can read their own new conversations" ON public.conversations;
DROP POLICY IF EXISTS "Members see conversations" ON public.conversations;

CREATE POLICY "Conversation creators and members can read"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT auth.uid()) = created_by)
    OR private.is_genie_conversation_member(id)
  );

-- Contact details: keep the existing public/private SELECT policy unchanged.
-- Replace the ALL owner policy with write-only policies.
DROP POLICY IF EXISTS "Users manage their own contact details" ON public.profile_contact;

CREATE POLICY "Users insert their own contact details"
  ON public.profile_contact
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users update their own contact details"
  ON public.profile_contact
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users delete their own contact details"
  ON public.profile_contact
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Profile directory: public SELECT policy remains unchanged.
-- Replace the ALL owner policy with write-only policies.
DROP POLICY IF EXISTS "Users manage their own profile directory" ON public.profile_directory;

CREATE POLICY "Users insert their own profile directory"
  ON public.profile_directory
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users update their own profile directory"
  ON public.profile_directory
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users delete their own profile directory"
  ON public.profile_directory
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
