alter table public.genie_chess_matches
  drop constraint if exists genie_chess_matches_time_control_check;

alter table public.genie_chess_matches
  add constraint genie_chess_matches_time_control_check
  check (time_control_seconds = 0 or time_control_seconds between 60 and 10800);