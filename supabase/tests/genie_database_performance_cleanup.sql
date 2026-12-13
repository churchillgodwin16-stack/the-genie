-- Run after migration 20261213090000_genie_database_performance_cleanup.sql.
-- Read-only catalog assertions: this test does not modify application data.

DO $$
DECLARE
  v_qual text;
  v_check text;
BEGIN
  SELECT qual, with_check INTO v_qual, v_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'local_update_posts'
    AND policyname = 'Users can delete their own local updates';
  IF v_qual IS NULL OR lower(v_qual) NOT LIKE '%select auth.uid()%'
     OR v_qual NOT LIKE '%user_id%' THEN
    RAISE EXCEPTION 'DELETE ownership policy was not optimized as expected: %', v_qual;
  END IF;

  SELECT qual, with_check INTO v_qual, v_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'local_update_posts'
    AND policyname = 'Users can edit their own local updates';
  IF v_qual IS NULL OR v_check IS NULL
     OR lower(v_qual) NOT LIKE '%select auth.uid()%'
     OR lower(v_check) NOT LIKE '%select auth.uid()%'
     OR v_qual NOT LIKE '%user_id%' OR v_check NOT LIKE '%user_id%' THEN
    RAISE EXCEPTION 'UPDATE ownership policy was not optimized as expected: %, %', v_qual, v_check;
  END IF;

  SELECT with_check INTO v_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'local_update_posts'
    AND policyname = 'Users can publish their own local updates';
  IF v_check IS NULL OR lower(v_check) NOT LIKE '%select auth.uid()%'
     OR v_check NOT LIKE '%user_id%' THEN
    RAISE EXCEPTION 'INSERT ownership policy was not optimized as expected: %', v_check;
  END IF;

  IF to_regclass('public.conversation_members_user_idx') IS NULL
     OR to_regclass('public.conversation_members_user_conversation_idx') IS NOT NULL THEN
    RAISE EXCEPTION 'conversation_members duplicate-index cleanup is incomplete';
  END IF;

  IF to_regclass('public.friend_requests_recipient_status_idx') IS NULL
     OR to_regclass('public.friend_requests_recipient_status_created_idx') IS NOT NULL THEN
    RAISE EXCEPTION 'friend_requests duplicate-index cleanup is incomplete';
  END IF;
END
$$;
