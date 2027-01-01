-- CAM ERA: deliver shared-room invitations to registered devices.
-- Apply only after reviewing the matching Edge Function deployment.
create or replace function public.dispatch_genie_room_invite_push()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
 hook_secret text;
 sender_name text;
 room_title text;
begin
 if new.status <> 'pending' then return new; end if;
 select decrypted_secret into hook_secret
 from vault.decrypted_secrets
 where name = 'genie_push_hook_secret'
 limit 1;
 if hook_secret is null then return new; end if;
 select coalesce(nullif(username,''), genie_id, 'a CAM ERA member')
 into sender_name
 from public.profiles
 where user_id = new.inviter_id;
 select coalesce(nullif(title,''), 'a shared Genie room')
 into room_title
 from public.conversations
 where id = new.conversation_id;
 perform net.http_post(
  url := 'https://cmfvslnpgzkkzwqhaagy.supabase.co/functions/v1/genie-push',
  headers := jsonb_build_object(
   'Content-Type','application/json',
   'apikey','sb_publishable_bav2mIzVcI_OqsTeGGnWsQ_rbBPN2BV',
   'x-genie-push-hook',hook_secret
  ),
  body := jsonb_build_object(
   'kind','room_invite',
   'recipient_id',new.invitee_id,
   'sender_id',new.inviter_id,
   'sender_name',sender_name,
   'conversation_id',new.conversation_id,
   'room_title',room_title,
   'message_id',new.id
  ),
  timeout_milliseconds := 5000
 );
 return new;
end;
$function$;

drop trigger if exists genie_room_invite_push_after_insert on public.conversation_invites;
create trigger genie_room_invite_push_after_insert
after insert on public.conversation_invites
for each row execute function public.dispatch_genie_room_invite_push();
