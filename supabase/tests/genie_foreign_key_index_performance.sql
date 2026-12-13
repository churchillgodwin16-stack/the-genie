-- Read-only verification for the eight foreign-key supporting indexes.
DO $$
DECLARE
  item record;
  found_count integer;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('conversations', 'conversations_created_by_idx'),
      ('local_update_areas', 'local_update_areas_created_by_idx'),
      ('local_update_posts', 'local_update_posts_user_id_idx'),
      ('message_attachments', 'message_attachments_message_id_idx'),
      ('message_pins', 'message_pins_user_id_idx'),
      ('message_reactions', 'message_reactions_user_id_idx'),
      ('messages', 'messages_forwarded_from_message_id_idx'),
      ('messages', 'messages_sender_id_idx')
    ) AS expected(table_name, index_name)
  LOOP
    SELECT count(*) INTO found_count
    FROM pg_class idx
    JOIN pg_namespace ns ON ns.oid = idx.relnamespace
    JOIN pg_index ix ON ix.indexrelid = idx.oid
    JOIN pg_class tbl ON tbl.oid = ix.indrelid
    WHERE ns.nspname = 'public'
      AND tbl.relname = item.table_name
      AND idx.relname = item.index_name
      AND ix.indisvalid
      AND ix.indisready;
    IF found_count <> 1 THEN
      RAISE EXCEPTION 'Expected valid index %.% on public.%, found %',
        item.index_name, item.table_name, item.table_name, found_count;
    END IF;
  END LOOP;
END
$$;
