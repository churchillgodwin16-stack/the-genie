-- Add supporting indexes for foreign-key columns identified by Supabase's
-- unindexed_foreign_keys advisor. PostgreSQL does not create these automatically.
-- These indexes improve joins and parent-row UPDATE/DELETE checks as tables grow.

CREATE INDEX IF NOT EXISTS conversations_created_by_idx
  ON public.conversations (created_by);

CREATE INDEX IF NOT EXISTS local_update_areas_created_by_idx
  ON public.local_update_areas (created_by);

CREATE INDEX IF NOT EXISTS local_update_posts_user_id_idx
  ON public.local_update_posts (user_id);

CREATE INDEX IF NOT EXISTS message_attachments_message_id_idx
  ON public.message_attachments (message_id);

CREATE INDEX IF NOT EXISTS message_pins_user_id_idx
  ON public.message_pins (user_id);

CREATE INDEX IF NOT EXISTS message_reactions_user_id_idx
  ON public.message_reactions (user_id);

CREATE INDEX IF NOT EXISTS messages_forwarded_from_message_id_idx
  ON public.messages (forwarded_from_message_id);

CREATE INDEX IF NOT EXISTS messages_sender_id_idx
  ON public.messages (sender_id);
