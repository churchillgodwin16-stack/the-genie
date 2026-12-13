-- Read-only catalog assertions for 20261213100000_genie_overlapping_rls_policy_cleanup.sql.
-- These checks validate policy structure and preserved access predicates; they do not alter data.

DO $$
DECLARE
  v_count integer;
  v_qual text;
  v_check text;
BEGIN
  -- Conversations: exactly one authenticated SELECT policy; creators OR members.
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'conversations'
    AND cmd = 'SELECT'
    AND 'authenticated' = ANY (roles);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected one authenticated conversations SELECT policy, found %', v_count;
  END IF;

  SELECT qual INTO v_qual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'conversations'
    AND policyname = 'Conversation creators and members can read';
  IF v_qual IS NULL
     OR v_qual NOT LIKE '%created_by%'
     OR v_qual NOT LIKE '%is_genie_conversation_member%' THEN
    RAISE EXCEPTION 'Conversation creator/member access predicate is missing: %', v_qual;
  END IF;

  -- Contact details: owner writes are command-specific; public/private SELECT is preserved.
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profile_contact'
    AND policyname IN (
      'Users insert their own contact details',
      'Users update their own contact details',
      'Users delete their own contact details'
    );
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Expected all three profile_contact write policies, found %', v_count;
  END IF;

  SELECT qual INTO v_qual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profile_contact'
    AND policyname = 'Public phone numbers are viewable and private numbers are owner';
  IF v_qual IS NULL
     OR v_qual NOT LIKE '%phone_is_public%'
     OR v_qual NOT LIKE '%user_id%' THEN
    RAISE EXCEPTION 'profile_contact public/private SELECT rule was not preserved: %', v_qual;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profile_contact'
    AND cmd = 'ALL';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Unexpected ALL policy remains on profile_contact';
  END IF;

  -- Profile directory: public SELECT remains true; owner writes are command-specific.
  SELECT qual INTO v_qual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profile_directory'
    AND policyname = 'Profile directory is viewable by everyone';
  IF v_qual IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'profile_directory public SELECT policy changed: %', v_qual;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profile_directory'
    AND policyname IN (
      'Users insert their own profile directory',
      'Users update their own profile directory',
      'Users delete their own profile directory'
    );
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Expected all three profile_directory write policies, found %', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profile_directory'
    AND cmd = 'ALL';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Unexpected ALL policy remains on profile_directory';
  END IF;

  -- Verify all owner write policies use user_id ownership predicates.
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profile_contact', 'profile_directory')
      AND policyname IN (
        'Users insert their own contact details',
        'Users update their own contact details',
        'Users delete their own contact details',
        'Users insert their own profile directory',
        'Users update their own profile directory',
        'Users delete their own profile directory'
      )
      AND (
        (cmd IN ('INSERT') AND (with_check IS NULL OR with_check NOT LIKE '%user_id%'))
        OR (cmd = 'UPDATE' AND (qual IS NULL OR with_check IS NULL OR qual NOT LIKE '%user_id%' OR with_check NOT LIKE '%user_id%'))
        OR (cmd = 'DELETE' AND (qual IS NULL OR qual NOT LIKE '%user_id%'))
      )
  ) THEN
    RAISE EXCEPTION 'One or more owner write policies lack user_id checks';
  END IF;
END
$$;
