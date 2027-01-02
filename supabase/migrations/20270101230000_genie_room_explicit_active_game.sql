-- Track the game explicitly selected for a shared room.
-- A Games room can exist without a selected game; NULL means keep the room empty.
alter table public.genie_room_state
  add column if not exists active_game_id text;
