-- Lock message edits and moderation behind narrowly-scoped RPCs.
-- RLS alone cannot restrict which columns a sender updates.
drop policy if exists community_messages_update_own on public.community_messages;
drop policy if exists community_messages_moderate on public.community_messages;

revoke update on public.community_messages from authenticated;

create or replace function public.edit_community_message(
  p_message_id uuid,
  p_body text,
  p_attachments jsonb default '[]'::jsonb
)
returns public.community_messages
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_message public.community_messages%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_body is null or char_length(p_body) > 10000 then
    raise exception 'Message body must be 1 to 10000 characters';
  end if;
  if p_attachments is null or jsonb_typeof(p_attachments) <> 'array'
     or jsonb_array_length(p_attachments) > 10 then
    raise exception 'Invalid attachment list';
  end if;

  update public.community_messages
  set body = p_body,
      attachments = p_attachments,
      edited_at = now(),
      updated_at = now()
  where id = p_message_id
    and sender_id = auth.uid()
    and deleted_at is null
    and public.is_community_room_member(room_id)
  returning * into v_message;

  if not found then
    raise exception 'Message not found or edit not permitted' using errcode = '42501';
  end if;
  return v_message;
end;
$$;

create or replace function public.remove_community_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_message public.community_messages%rowtype;
  v_can_moderate boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_message
  from public.community_messages
  where id = p_message_id and deleted_at is null;

  if not found then
    raise exception 'Message not found';
  end if;

  v_can_moderate := public.is_admin()
    or public.community_room_role(v_message.room_id) in ('teacher', 'moderator');

  if v_message.sender_id <> auth.uid() and not v_can_moderate then
    raise exception 'Message removal not permitted' using errcode = '42501';
  end if;

  if not public.is_community_room_member(v_message.room_id) and not public.is_admin() then
    raise exception 'Room membership required' using errcode = '42501';
  end if;

  update public.community_messages
  set deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
  where id = p_message_id;
end;
$$;

grant execute on function public.edit_community_message(uuid, text, jsonb) to authenticated;
grant execute on function public.remove_community_message(uuid) to authenticated;
