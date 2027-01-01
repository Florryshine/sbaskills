-- =============================================================================
-- SBA Community: correctness, security hardening and message read receipts.
-- =============================================================================
-- Repairs shipped with this migration (each item is idempotent):
--  1. Messaging: "attachments must be a list" is no longer reported as the
--     "at most 5 attachments" error (the wording that hid the client-side
--     double-encoding outage). community_send_message / community_edit_message
--     now separate the type check from the count check.
--  2. community_resolve_notify_targets: thread followers are correlated to the
--     community (a forged cross-community follow can no longer receive reply
--     notifications leaking another community's content) and members who chose
--     "nothing" (notify_level = 'none') are no longer notified directly.
--  3. community_unread_summary: direct mentions only raise the mention badge of
--     the channel the mentioned message is actually in.
--  4. community_live_heartbeat: no longer fails for sessions without a chat
--     channel (NULL channel_id previously aborted attendance tracking).
--  5. community_live_active_count: restricted to members of the session's
--     community (was a cross-community listener-count oracle).
--  6. community_poll_votes_after: vote_counts are MERGED, not replaced - the
--     old object_agg dropped every option the current ballot did not touch,
--     permanently corrupting stored results.
--  7. community_poll_set_status: reopening a poll clears closes_at so an
--     expired poll can genuinely be reopened.
--  8. community_members_guard_update: muted members can no longer clear their
--     own mute with a direct table UPDATE.
--  9. Insert policies: mass mentions (mention_all / mention_group_ids) and
--     forged mention rows for non-members are rejected for non-staff inserts;
--     thread follows must correlate message and community.
-- 10. NEW: message read receipts (community_message_views + two RPCs) with
--     moderator-only visibility, plus a per-user viewer_count on
--     community_message_view and a batched poll-state reader for catch-up.
-- 11. Trigger functions are no longer directly executable by authenticated
--     clients (they are only ever fired by the database).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Messaging: clear attachment errors
-- ---------------------------------------------------------------------------
create or replace function public.community_send_message(
  p_channel_id uuid,
  p_content text,
  p_attachments jsonb default '[]'::jsonb,
  p_reply_to_id bigint default null,
  p_mention_user_ids uuid[] default '{}',
  p_live_session_id uuid default null,
  p_mention_all boolean default false,
  p_mention_group_ids uuid[] default '{}'
)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_channel public.community_channels;
  v_role text;
  v_content text := trim(coalesce(p_content, ''));
  v_attachments jsonb := coalesce(p_attachments, '[]'::jsonb);
  v_id bigint;
  v_parent public.community_messages;
  v_root bigint;
  v_mentions uuid[];
  v_mention_names text[];
  v_notify uuid[];
  v_groups uuid[] := '{}';
  v_mass boolean := false;
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;

  select * into v_channel from public.community_channels where id = p_channel_id;
  if not found then raise exception 'Channel not found' using errcode = 'P0002'; end if;
  if v_channel.is_archived or v_channel.is_locked then
    raise exception 'This channel is read-only' using errcode = '42501';
  end if;

  v_role := public.community_role(v_channel.community_id);
  if v_role not in ('admin', 'staff', 'moderator', 'member') then
    raise exception 'You are not an active member of this community' using errcode = '42501';
  end if;
  if v_role = 'member' and public.community_is_muted(v_channel.community_id) then
    raise exception 'You are muted in this community' using errcode = '42501';
  end if;
  if v_channel.kind = 'announcements' and v_role not in ('admin', 'staff') then
    raise exception 'Only tutors and administrators can post announcements' using errcode = '42501';
  end if;

  if cardinality(coalesce(p_mention_user_ids, '{}')) > 10 then
    raise exception 'You can mention at most 10 people in one message' using errcode = '22023';
  end if;
  -- @everyone and @group are mass mentions: tutors and administrators only.
  if cardinality(coalesce(p_mention_group_ids, '{}')) > 0 then
    select coalesce(array_agg(g.id), '{}') into v_groups
    from public.community_mention_groups g
    where g.community_id = v_channel.community_id and g.id = any(p_mention_group_ids);
    if cardinality(v_groups) <> cardinality(p_mention_group_ids) or cardinality(v_groups) = 0 then
      raise exception 'Unknown group' using errcode = '22023';
    end if;
  end if;
  v_mass := coalesce(p_mention_all, false) or cardinality(v_groups) > 0;
  if v_mass then
    if v_role not in ('admin', 'staff') then
      raise exception 'Only tutors and administrators can mention everyone or a group' using errcode = 'SB005';
    end if;
    -- One mass mention per tutor per community every two minutes keeps a large
    -- community from being notified in a burst.
    perform pg_advisory_xact_lock(hashtext('community-mass-mention:' || auth.uid()::text || ':' || v_channel.community_id::text));
    if exists (
      select 1 from public.community_messages m
      where m.author_id = auth.uid() and m.community_id = v_channel.community_id
        and (m.mention_all or cardinality(m.mention_group_ids) > 0)
        and m.created_at > now() - interval '2 minutes'
    ) then
      raise exception 'Please wait two minutes before mentioning everyone or a group again' using errcode = 'SB006';
    end if;
  end if;

  -- Content rules. The type check and the count check are separate on purpose:
  -- a client that double-encodes the attachment list (a jsonb string scalar)
  -- must be told the payload is not a list, not that there are too many.
  if jsonb_typeof(v_attachments) <> 'array' then
    raise exception 'Attachments must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(v_attachments) > 5 then
    raise exception 'A message can have at most 5 attachments' using errcode = '22023';
  end if;
  if v_channel.kind = 'announcements' and char_length(v_content) < 10 then
    raise exception 'Announcements need at least 10 characters' using errcode = '22023';
  end if;
  if char_length(v_content) = 0 and jsonb_array_length(v_attachments) = 0 then
    raise exception 'Message cannot be empty' using errcode = '22023';
  end if;
  if char_length(v_content) > 4000 then
    raise exception 'Message is too long (4,000 characters max)' using errcode = '22023';
  end if;

  -- Reply target
  if p_reply_to_id is not null then
    select * into v_parent from public.community_messages
     where id = p_reply_to_id and channel_id = p_channel_id and deleted_at is null;
    if not found then
      raise exception 'The message you are replying to was removed' using errcode = 'P0002';
    end if;
    v_root := coalesce(v_parent.reply_to_id, v_parent.id);
    -- Threads are flat: a reply to a reply attaches to the thread root, so the
    -- whole conversation is one list and the root's reply_count stays accurate.
    p_reply_to_id := v_root;
  end if;

  -- Live chat is only open while the session is live.
  if v_channel.kind = 'live' then
    if p_live_session_id is null or not exists (
      select 1 from public.community_live_sessions s
       where s.id = p_live_session_id and s.community_id = v_channel.community_id
         and s.chat_channel_id = p_channel_id and s.status = 'live'
    ) then
      raise exception 'Live chat is only available during a live session' using errcode = '42501';
    end if;
  end if;

  -- Rate limits (members only). The advisory lock makes concurrent posts serialise.
  perform pg_advisory_xact_lock(hashtext('community-send:' || auth.uid()::text || ':' || p_channel_id::text));
  if v_role = 'member' then
    if v_channel.slow_mode_seconds > 0 and exists (
      select 1 from public.community_messages
       where channel_id = p_channel_id and author_id = auth.uid()
         and created_at > now() - make_interval(secs => v_channel.slow_mode_seconds)
    ) then
      raise exception 'Slow mode is on. Please wait before posting again' using errcode = 'SB001';
    end if;
    if (select count(*) from public.community_messages
         where author_id = auth.uid() and created_at > now() - interval '60 seconds') >= 10 then
      raise exception 'You are sending messages too quickly' using errcode = 'SB002';
    end if;
  end if;

  -- Staff post as moderators of any community; make sure they have a membership row.
  if v_role in ('admin', 'staff') then
    insert into public.community_members (community_id, user_id, status)
    values (v_channel.community_id, auth.uid(), 'active')
    on conflict (community_id, user_id) do nothing;
  end if;

  insert into public.community_messages
    (community_id, channel_id, live_session_id, author_id, content, attachments, reply_to_id, is_announcement,
     mention_all, mention_group_ids)
  values
    (v_channel.community_id, p_channel_id,
     case when v_channel.kind = 'live' then p_live_session_id end,
     auth.uid(), v_content, v_attachments, p_reply_to_id, v_channel.kind = 'announcements',
     v_mass and coalesce(p_mention_all, false), v_groups)
  returning id into v_id;

  -- Mentions + parent author + thread followers are resolved with definer rights.
  select mention_ids, mention_names, notify_ids into v_mentions, v_mention_names, v_notify
  from public.community_resolve_notify_targets(
    v_channel.community_id, auth.uid(), v_root, v_parent.author_id, coalesce(p_mention_user_ids, '{}'));

  if cardinality(v_mentions) > 0 then
    insert into public.community_mentions (community_id, message_id, user_id, user_name)
    select v_channel.community_id, v_id, t.user_id, t.user_name
    from unnest(v_mentions, v_mention_names) as t(user_id, user_name)
    on conflict do nothing;
  end if;

  select jsonb_build_object(
           'message', to_jsonb(v),
           'notify_user_ids', to_jsonb(v_notify),
           'mention_user_ids', to_jsonb(v_mentions),
           'mention_all', coalesce(p_mention_all, false) and v_mass,
           'mention_group_ids', to_jsonb(v_groups))
    into v_result
  from public.community_message_view v where v.id = v_id;

  return v_result;
end $$;

create or replace function public.community_edit_message(p_message_id bigint, p_content text, p_attachments jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
  v_content text := trim(coalesce(p_content, ''));
  v_attachments jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  select * into v_msg from public.community_messages where id = p_message_id;
  if not found or v_msg.deleted_at is not null then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if v_msg.author_id <> auth.uid() then
    raise exception 'You can only edit your own messages' using errcode = '42501';
  end if;
  if jsonb_typeof(v_attachments) <> 'array' then
    raise exception 'Attachments must be a list' using errcode = '22023';
  end if;
  if char_length(v_content) = 0 and jsonb_array_length(v_attachments) = 0 then
    raise exception 'Message cannot be empty' using errcode = '22023';
  end if;
  if char_length(v_content) > 4000 then
    raise exception 'Message is too long (4,000 characters max)' using errcode = '22023';
  end if;
  if jsonb_array_length(v_attachments) > 5 then
    raise exception 'A message can have at most 5 attachments' using errcode = '22023';
  end if;

  update public.community_messages
     set content = v_content, attachments = v_attachments, edited_at = now()
   where id = p_message_id
  returning * into v_msg;

  return (select jsonb_build_object('message', to_jsonb(v)) from public.community_message_view v where v.id = p_message_id);
end $$;

-- Soft delete. Authors can remove their own messages; moderators can remove
-- any. Redefined here to also purge read receipts: they serve no purpose once
-- the message is hidden and must not linger as private activity data.
create or replace function public.community_delete_message(p_message_id bigint, p_reason text default '')
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
  v_role text;
begin
  select * into v_msg from public.community_messages where id = p_message_id;
  if not found or v_msg.deleted_at is not null then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  v_role := public.community_role(v_msg.community_id);
  if v_msg.author_id <> auth.uid() and v_role not in ('admin', 'staff', 'moderator') then
    raise exception 'You cannot remove this message' using errcode = '42501';
  end if;

  update public.community_messages
     set deleted_at = now(), deleted_by = auth.uid(),
         delete_reason = left(case when v_msg.author_id = auth.uid() then '' else coalesce(p_reason, '') end, 300),
         content = '', attachments = '[]'::jsonb
   where id = p_message_id;

  -- Read receipts are purged through a definer helper (the table grants no
  -- direct DELETE to clients); the helper re-checks that the caller is the
  -- author or a moderator of the message's community.
  perform public.community_message_views_purge(p_message_id, v_msg.community_id, v_msg.author_id);

  if v_msg.is_pinned then
    update public.community_messages set is_pinned = false, pinned_by = null, pinned_at = null where id = p_message_id;
  end if;

  if v_msg.author_id <> auth.uid() then
    insert into public.community_mod_actions (community_id, actor_id, action, target_user_id, target_message_id, reason)
    values (v_msg.community_id, auth.uid(), 'remove_message', v_msg.author_id, p_message_id, left(coalesce(p_reason, ''), 300));
  end if;
  return jsonb_build_object('id', p_message_id, 'deleted', true, 'channel_id', v_msg.channel_id);
end $$;

-- ---------------------------------------------------------------------------
-- 2. Notification targets: community correlation + "nothing" preference
-- ---------------------------------------------------------------------------
create or replace function public.community_resolve_notify_targets(
  p_community_id uuid, p_sender uuid, p_root_message_id bigint, p_parent_author_id uuid, p_mention_candidates uuid[]
)
returns table (mention_ids uuid[], mention_names text[], notify_ids uuid[])
language plpgsql security definer set search_path = public as $$
declare
  v_mentions uuid[];
  v_names text[];
  v_notify uuid[];
begin
  if auth.uid() is distinct from p_sender or not public.community_can_read(p_community_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select coalesce(array_agg(t.user_id order by t.user_id), '{}'::uuid[]),
         coalesce(array_agg(t.user_name order by t.user_id), '{}'::text[])
    into v_mentions, v_names
  from (
    select m.user_id, coalesce(nullif(trim(pr.full_name), ''), 'Member') as user_name
    from public.community_members m
    left join public.profiles pr on pr.id = m.user_id
    where m.community_id = p_community_id and m.status = 'active'
      and m.user_id <> p_sender and m.user_id = any(coalesce(p_mention_candidates, '{}'))
    order by m.user_id
    limit 10
  ) t;

  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_notify
  from unnest(
    v_mentions
    || case when p_parent_author_id is not null and p_parent_author_id <> p_sender
            then array[p_parent_author_id] else '{}'::uuid[] end
    || coalesce((
         select array_agg(f.user_id) from (
           select f.user_id from public.community_thread_follows f
            where f.message_id = p_root_message_id
              and f.community_id = p_community_id
              and f.user_id <> p_sender
              and not exists (select 1 from public.community_bans b where b.community_id = p_community_id
                               and b.user_id = f.user_id and (b.expires_at is null or b.expires_at > now()))
            limit 200
         ) f
       ), '{}'::uuid[])
  ) x
  where not exists (select 1 from public.community_bans b where b.community_id = p_community_id
                     and b.user_id = x and (b.expires_at is null or b.expires_at > now()))
    -- "Nothing" means no direct notifications: mentions still render, the
    -- bell stays silent.
    and not exists (select 1 from public.community_members nm
                      where nm.community_id = p_community_id and nm.user_id = x
                        and nm.status = 'active' and nm.notify_level = 'none');

  return query select v_mentions, v_names, v_notify;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Unread badges: mentions belong to the channel the message is in
-- ---------------------------------------------------------------------------
create or replace function public.community_unread_summary()
returns table (community_id uuid, channel_id uuid, unread_count bigint, last_message_id bigint, mention_count bigint)
language sql stable security invoker set search_path = public as $$
  select c.community_id, c.id,
    (select count(*) from (
       select 1 from public.community_messages m
        where m.channel_id = c.id
          and m.id > coalesce(r.last_read_message_id, 0)
          and m.author_id <> auth.uid()
          and m.deleted_at is null
        limit 100) x),
    coalesce((select max(m.id) from public.community_messages m where m.channel_id = c.id), 0),
    (select count(*) from (
       select 1 from public.community_messages m
        where m.channel_id = c.id
          and m.id > coalesce(r.last_read_message_id, 0)
          and m.author_id <> auth.uid()
          and m.deleted_at is null
          and (m.mention_all or exists (
                 select 1 from public.community_mention_group_members gm
                  where gm.user_id = auth.uid() and gm.status = 'active' and gm.group_id = any(m.mention_group_ids)))
       union all
       select 1 from public.community_mentions mi
        where mi.user_id = auth.uid()
          and mi.message_id > coalesce(r.last_read_message_id, 0)
          and mi.community_id = c.community_id
          and exists (select 1 from public.community_messages mm
                        where mm.id = mi.message_id and mm.channel_id = c.id and mm.deleted_at is null)
        limit 100) y)
  from public.community_channels c
  join public.community_members me
    on me.community_id = c.community_id and me.user_id = auth.uid() and me.status = 'active'
   and not public.community_is_banned(c.community_id)
  left join public.community_channel_reads r
    on r.channel_id = c.id and r.user_id = auth.uid()
  where not c.is_archived
$$;

-- ---------------------------------------------------------------------------
-- 4. Live sessions: heartbeat survives a missing chat channel
-- ---------------------------------------------------------------------------
create or replace function public.community_live_heartbeat(p_session_id uuid, p_identity text default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_session public.community_live_sessions;
  v_row public.community_live_attendance;
  v_now timestamptz := now();
  v_active int;
  v_cap int;
begin
  select * into v_session from public.community_live_sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not public.community_can_read(v_session.community_id) then
    raise exception 'You are not a member of this community' using errcode = '42501';
  end if;
  if v_session.status <> 'live' then
    raise exception 'This session is not live' using errcode = '42501';
  end if;

  select * into v_row from public.community_live_attendance where session_id = p_session_id and user_id = auth.uid();
  if not found then
    perform pg_advisory_xact_lock(hashtext('community-live:' || p_session_id::text));
    -- The cap applies to listeners; hosts and co-hosts are not counted against it.
    v_active := public.community_live_active_count(p_session_id, true);
    v_cap := v_session.listener_cap;
    if v_active >= v_cap and not public.community_is_staff() then
      raise exception 'This live room is full' using errcode = 'SB004';
    end if;
    -- user_name is a snapshot (profiles are not readable across users under RLS).
    insert into public.community_live_attendance (session_id, user_id, user_name, identity, joined_at, last_seen_at)
    values (p_session_id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), 'Member'),
            left(coalesce(p_identity, ''), 64), v_now, v_now);
  else
    update public.community_live_attendance
       set seconds_listened = seconds_listened + case when v_row.last_seen_at > v_now - interval '3 minutes'
                                                     then least(extract(epoch from (v_now - v_row.last_seen_at))::int, 120) else 0 end,
           last_seen_at = v_now, left_at = null,
           identity = case when p_identity is null or p_identity = '' then identity else left(p_identity, 64) end
     where session_id = p_session_id and user_id = auth.uid();
  end if;

  v_active := public.community_live_active_count(p_session_id);

  -- Sessions whose community has no live channel must still track attendance.
  if v_session.chat_channel_id is not null then
    insert into public.community_channel_reads (channel_id, user_id, last_read_message_id)
    values (v_session.chat_channel_id, auth.uid(),
            coalesce((select max(id) from public.community_messages where channel_id = v_session.chat_channel_id), 0))
    on conflict (channel_id, user_id) do nothing;
  end if;

  return jsonb_build_object('ok', true, 'active', v_active, 'peak', greatest(v_session.peak_listeners, v_active));
end $$;

-- Listener counts are room state of ONE community: only its members may poll.
create or replace function public.community_live_active_count(p_session_id uuid, p_listeners_only boolean default false)
returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.community_live_attendance a
  join public.community_live_sessions s on s.id = a.session_id
  where a.session_id = p_session_id and a.last_seen_at > now() - interval '2 minutes'
    and public.community_can_read(s.community_id)
    and (not p_listeners_only or not exists (
      select 1 from public.profiles pr where pr.id = a.user_id and pr.role in ('admin', 'tutor')))
$$;

-- ---------------------------------------------------------------------------
-- 5. Polls: merge counts, reopen expired polls, batch state reader
-- ---------------------------------------------------------------------------
create or replace function public.community_poll_votes_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_poll uuid;
  v_old smallint[];
  v_new smallint[];
begin
  if TG_OP = 'INSERT' then
    v_poll := new.poll_id; v_old := '{}'; v_new := coalesce(new.option_ids, '{}');
  elsif TG_OP = 'DELETE' then
    v_poll := old.poll_id; v_old := coalesce(old.option_ids, '{}'); v_new := '{}';
  else
    v_poll := new.poll_id; v_old := coalesce(old.option_ids, '{}'); v_new := coalesce(new.option_ids, '{}');
  end if;

  perform set_config('sba.community_system', 'on', true);
  -- Merge, never replace: a fresh object_agg over only the touched options
  -- would silently drop every other option's stored count.
  update public.community_polls p
     set vote_counts = coalesce(p.vote_counts, '{}'::jsonb) || coalesce((
           select jsonb_object_agg(d.k, greatest(coalesce((p.vote_counts ->> d.k)::int, 0) + d.delta, 0))
           from (
             select x.o::text as k, sum(x.s) as delta
             from (
               select unnest(v_new) as o, 1 as s
               union all
               select unnest(v_old) as o, -1 as s
             ) x
             group by x.o
           ) d), '{}'::jsonb),
         total_votes = greatest(total_votes + case when TG_OP = 'INSERT' then 1 when TG_OP = 'DELETE' then -1 else 0 end, 0)
   where p.id = v_poll;
  return coalesce(new, old);
end $$;

create or replace function public.community_poll_set_status(p_poll_id uuid, p_status text)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_poll public.community_polls;
begin
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can close or reopen polls' using errcode = '42501';
  end if;
  if p_status not in ('open', 'closed') then
    raise exception 'Invalid poll status' using errcode = '22023';
  end if;
  select * into v_poll from public.community_polls where id = p_poll_id;
  if not found then raise exception 'Poll not found' using errcode = 'P0002'; end if;

  update public.community_polls
     set status = p_status,
         -- Reopening clears the deadline: an expired poll stays "closed"
         -- while closes_at is in the past, which made "Reopen poll" a no-op.
         closes_at = case when p_status = 'open' then null else closes_at end,
         closed_at = case when p_status = 'closed' then now() else null end,
         closed_by = case when p_status = 'closed' then auth.uid() else null end
   where id = p_poll_id;

  return jsonb_build_object('poll', public.community_poll_state(p_poll_id));
end $$;

-- Batched per-user poll state for the client's catch-up refresh (max 25).
create or replace function public.community_poll_states(p_poll_ids uuid[])
returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(public.community_poll_state(p.id) order by p.id), '[]'::jsonb)
  from (select t.x as id from unnest(coalesce(p_poll_ids, '{}')) as t(x) group by t.x limit 25) u
  join public.community_polls p on p.id = u.id
$$;

-- ---------------------------------------------------------------------------
-- 6. Membership: mutes can only be lifted by moderators
-- ---------------------------------------------------------------------------
create or replace function public.community_members_guard_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.status <> new.status or old.role <> new.role)
     and not (public.community_can_moderate(new.community_id) or auth.uid() is null) then
    raise exception 'Only moderators can change membership status' using errcode = '42501';
  end if;
  if (old.muted_until is distinct from new.muted_until or old.mute_reason is distinct from new.mute_reason)
     and not (public.community_can_moderate(new.community_id) or auth.uid() is null) then
    raise exception 'Only moderators can change mute state' using errcode = '42501';
  end if;
  if old.user_id <> new.user_id or old.community_id <> new.community_id then
    raise exception 'Membership identity cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Insert policies: mass mentions, forged mentions, thread-follow scope
-- ---------------------------------------------------------------------------
drop policy if exists "community_messages_member_insert" on public.community_messages;
create policy "community_messages_member_insert" on public.community_messages
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and is_pinned = false
    and deleted_at is null
    and public.community_can_read(community_messages.community_id)
    and (public.community_is_staff() or not public.community_is_muted(community_messages.community_id))
    and exists (
      select 1 from public.community_channels c
      where c.id = public.community_messages.channel_id
        and c.community_id = community_messages.community_id
        and not c.is_archived and not c.is_locked
    )
    and (
      public.community_is_staff()
      or exists (
        select 1 from public.community_channels c
        where c.id = public.community_messages.channel_id
          and c.community_id = community_messages.community_id
          and c.kind <> 'announcements'
      )
    )
    and (is_announcement = false or public.community_is_staff())
    -- @everyone / @group reach every member: staff-only, also on the direct
    -- insert path (the RPC already enforces this).
    and ((mention_all = false and cardinality(coalesce(mention_group_ids, '{}'::uuid[])) = 0)
         or public.community_is_staff())
  );

-- Pure predicate used by the mentions policy (definer: the caller cannot read
-- other members' rows under RLS). Exposes only active-membership, which the
-- member-search RPC already exposes.
create or replace function public.community_member_is_active(p_community_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.community_members m
    where m.community_id = p_community_id and m.user_id = p_user_id and m.status = 'active'
  );
$$;

drop policy if exists "community_mentions_author_insert" on public.community_mentions;
create policy "community_mentions_author_insert" on public.community_mentions
  for insert to authenticated
  with check (
    public.community_can_read(community_mentions.community_id)
    and exists (
      select 1 from public.community_messages m
      where m.id = community_mentions.message_id
        and m.author_id = (select auth.uid())
        and m.community_id = community_mentions.community_id
    )
    -- A mention row must name an actual active member: without this a member
    -- could fan out unlimited fake mention badges by inserting rows directly.
    and public.community_member_is_active(community_mentions.community_id, community_mentions.user_id)
  );

drop policy if exists "community_thread_follows_self" on public.community_thread_follows;
create policy "community_thread_follows_self" on public.community_thread_follows
  for all to authenticated
  using (
    user_id = auth.uid()
    and public.community_can_read(community_id)
    and exists (
      select 1 from public.community_messages m
      where m.id = message_id and m.community_id = community_id
    )
  )
  with check (
    user_id = auth.uid()
    and public.community_can_read(community_id)
    and exists (
      select 1 from public.community_messages m
      where m.id = message_id and m.community_id = community_id
    )
  );

-- ---------------------------------------------------------------------------
-- 8. Message read receipts
-- ---------------------------------------------------------------------------
-- One row per (message, viewer). `viewed_at` is the FIRST view (conflict does
-- nothing), so a student cannot inflate their own timestamp and repeat visits
-- stay write-free. Delivery (unread cursors) and viewing are separate states.
create table if not exists public.community_message_views (
  community_id uuid not null references public.communities(id) on delete cascade,
  message_id bigint not null references public.community_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists community_message_views_community_idx
  on public.community_message_views (community_id, user_id);

alter table public.community_message_views enable row level security;

-- Only tutors/administrators/moderators of the message's community may read
-- view rows. There is deliberately NO insert/update/delete policy: recording
-- happens only through community_message_record_views, which authenticates the
-- viewer server-side (read receipts cannot be fabricated for other users).
drop policy if exists "community_message_views_moderator_read" on public.community_message_views;
create policy "community_message_views_moderator_read" on public.community_message_views
  for select to authenticated
  using (public.community_can_moderate(community_id));

revoke all on public.community_message_views from anon;
revoke insert, update, delete, truncate on public.community_message_views from authenticated;
grant select on public.community_message_views to authenticated;

-- Definer helper used by community_delete_message: only the author or a
-- moderator of the community may purge a message's receipts.
create or replace function public.community_message_views_purge(p_message_id bigint, p_community_id uuid, p_author_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null
     or (auth.uid() is distinct from p_author_id and not public.community_can_moderate(p_community_id)) then
    raise exception 'You cannot remove this message' using errcode = '42501';
  end if;
  delete from public.community_message_views where message_id = p_message_id;
end $$;

-- Record the authenticated caller's first view of up to 50 messages. Only
-- messages the caller can actually read, and never the caller's own posts.
create or replace function public.community_message_record_views(p_message_ids bigint[])
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  insert into public.community_message_views (community_id, message_id, user_id)
  select m.community_id, m.id, auth.uid()
  from (select t.x as id from unnest(coalesce(p_message_ids, '{}')) as t(x) group by t.x limit 50) ids
  join public.community_messages m on m.id = ids.id
  where m.deleted_at is null
    and m.author_id <> auth.uid()
    and public.community_can_read(m.community_id)
  on conflict (message_id, user_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Who viewed a message (staff/moderators of that community only). For
-- announcements the audience is exactly the active members, so the members who
-- have NOT viewed yet are returned as well. Lists are capped at 200 rows; the
-- counts are exact.
create or replace function public.community_message_viewers(p_message_id bigint)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_msg public.community_messages;
  v_viewers jsonb;
  v_non_viewers jsonb;
  v_audience int;
begin
  select * into v_msg from public.community_messages where id = p_message_id and deleted_at is null;
  if not found then raise exception 'Message not found' using errcode = 'P0002'; end if;
  if not public.community_can_moderate(v_msg.community_id) then
    raise exception 'Only tutors and moderators can see who viewed a message' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name, 'viewed_at', x.viewed_at)), '[]'::jsonb)
    into v_viewers
  from (
    select v.user_id, coalesce(nullif(trim(pr.full_name), ''), 'Member') as name, v.viewed_at
    from public.community_message_views v
    left join public.profiles pr on pr.id = v.user_id
    where v.message_id = p_message_id
    order by v.viewed_at desc
    limit 200
  ) x;

  v_audience := null;
  v_non_viewers := '[]'::jsonb;
  if v_msg.is_announcement then
    select count(*) into v_audience
    from public.community_members m
    where m.community_id = v_msg.community_id and m.status = 'active'
      and m.user_id <> v_msg.author_id
      and not exists (select 1 from public.community_bans b where b.community_id = v_msg.community_id
                       and b.user_id = m.user_id and (b.expires_at is null or b.expires_at > now()));
    select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name)), '[]'::jsonb)
      into v_non_viewers
    from (
      select m.user_id, coalesce(nullif(trim(pr.full_name), ''), 'Member') as name
      from public.community_members m
      left join public.profiles pr on pr.id = m.user_id
      where m.community_id = v_msg.community_id and m.status = 'active'
        and m.user_id <> v_msg.author_id
        and not exists (select 1 from public.community_bans b where b.community_id = v_msg.community_id
                         and b.user_id = m.user_id and (b.expires_at is null or b.expires_at > now()))
        and not exists (select 1 from public.community_message_views v
                          where v.message_id = p_message_id and v.user_id = m.user_id)
      order by 2
      limit 200
    ) x;
  end if;

  return jsonb_build_object(
    'message_id', p_message_id,
    'is_announcement', v_msg.is_announcement,
    'viewer_count', (select count(*) from public.community_message_views where message_id = p_message_id),
    'viewers', v_viewers,
    'audience_count', v_audience,
    'non_viewers', v_non_viewers
  );
end $$;

-- ---------------------------------------------------------------------------
-- 9. Message view: per-user viewer count for staff/moderators (appended)
-- ---------------------------------------------------------------------------
create or replace view public.community_message_view
with (security_invoker = on) as
select
  m.id, m.community_id, m.channel_id, m.live_session_id, m.author_id,
  m.author_name, m.author_avatar_url, m.author_role,
  m.content, m.attachments, m.reply_to_id, m.reply_count,
  m.is_announcement, m.is_pinned, m.pinned_at, m.edited_at, m.created_at,
  (select jsonb_build_object('id', p.id, 'author_name', p.author_name, 'content', left(p.content, 140))
     from public.community_messages p where p.id = m.reply_to_id) as reply_preview,
  r.reactions,
  r.my_reactions,
  exists (select 1 from public.community_thread_follows f
           where f.message_id = coalesce(m.reply_to_id, m.id) and f.user_id = auth.uid()) as followed_by_me,
  m.mention_all,
  m.mention_group_ids,
  coalesce((
    select jsonb_agg(jsonb_build_object('user_id', mi.user_id, 'name', nullif(mi.user_name, '')) order by mi.user_id)
    from public.community_mentions mi where mi.message_id = m.id
  ), '[]'::jsonb) as mention_names,
  coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by g.name)
    from public.community_mention_groups g where g.id = any(m.mention_group_ids)
  ), '[]'::jsonb) as mention_groups,
  (select public.community_poll_state(p.id) from public.community_polls p where p.message_id = m.id) as poll,
  -- Read receipts are private student activity: only moderators of the
  -- message's community see the count (an index-only scan on the primary key).
  case when public.community_can_moderate(m.community_id)
       then (select count(*) from public.community_message_views v where v.message_id = m.id)
       else null end as viewer_count
from public.community_messages m
left join lateral (
  select coalesce(jsonb_object_agg(x.emoji, x.cnt), '{}'::jsonb) as reactions,
         coalesce(array_agg(x.emoji order by x.emoji) filter (where x.mine), '{}'::text[]) as my_reactions
  from (
    select emoji, count(*) as cnt, bool_or(user_id = auth.uid()) as mine
    from public.community_reactions where message_id = m.id group by emoji
  ) x
) r on true
where m.deleted_at is null;

grant select on public.community_message_view to authenticated;
revoke all on public.community_message_view from anon;

-- ---------------------------------------------------------------------------
-- 10. Grants: new client-callable RPCs; trigger functions become non-callable
-- ---------------------------------------------------------------------------
grant execute on function public.community_message_record_views(bigint[]) to authenticated;
grant execute on function public.community_message_viewers(bigint) to authenticated;
grant execute on function public.community_message_views_purge(bigint, uuid, uuid) to authenticated;
grant execute on function public.community_poll_states(uuid[]) to authenticated;
grant execute on function public.community_member_is_active(uuid, uuid) to authenticated;
revoke execute on function public.community_member_is_active(uuid, uuid) from anon;

-- Trigger functions are only ever fired by the database; direct calls error on
-- unbound NEW/OLD anyway. (Firing a trigger does not require EXECUTE.)
do $$
  declare f record;
begin
  for f in select p.oid from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           join pg_catalog.pg_type t on t.oid = p.prorettype
          where n.nspname = 'public' and p.proname like 'community_%' and t.typname = 'trigger'
  loop
    execute format('revoke execute on function public.%s from authenticated', f.oid::regprocedure);
  end loop;
end $$;

-- Run last so it covers every function defined above (anon/PUBLIC never need
-- any community function).
do $$
  declare f record;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'community_%'
  loop
    execute format('revoke execute on function public.%s from public, anon', f.oid::regprocedure);
  end loop;
end $$;
