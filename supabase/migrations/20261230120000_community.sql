-- =============================================================================
-- SBA Community: subject communities, messaging, moderation, live audio
-- =============================================================================
-- Idempotent: every statement is safe to re-run.
-- Non-destructive: creates new objects only, plus ONE additive index on
-- public.profiles (for @mention autocomplete). No existing table is altered
-- and no existing row is modified.
--
-- Design summary
--  * All access control is enforced in Postgres (RLS) AND re-checked inside
--    each write function (SECURITY INVOKER, so RLS still applies).
--  * Messages use a bigint identity: cheap keyset pagination, cheap unread
--    counting and no write amplification on hot channels.
--  * Author display name/avatar is snapshotted on the message because the
--    existing profiles policy only lets students read their own row.
--  * Nothing fans out "every event to every member". Unread state is derived
--    per user; notifications are only created for direct interactions
--    (replies, mentions, followed threads) or via an explicit, chunked job.
--  * Anon has no access. Authenticated users only see communities they are
--    members of (plus the community directory for discovery).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 40),
  name text not null check (char_length(name) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  emoji text not null default '📚' check (char_length(emoji) <= 8),
  cover_url text,
  kind text not null default 'subject' check (kind in ('general', 'subject', 'course', 'cohort')),
  join_policy text not null default 'open' check (join_policy in ('open', 'approval')),
  auto_join_new_students boolean not null default false,
  is_archived boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.community_channels (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 1 and 40),
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  kind text not null default 'text' check (kind in ('text', 'announcements', 'live')),
  position int not null default 0,
  slow_mode_seconds int not null default 0 check (slow_mode_seconds between 0 and 3600),
  is_locked boolean not null default false,
  is_archived boolean not null default false,
  last_message_at timestamptz,
  last_message_id bigint,
  created_at timestamptz not null default now(),
  unique (community_id, slug)
);

create table if not exists public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('member', 'moderator')),
  status text not null default 'active' check (status in ('active', 'pending')),
  notify_level text not null default 'mentions' check (notify_level in ('all', 'mentions', 'none')),
  notify_live boolean not null default true,
  muted_until timestamptz,
  mute_reason text not null default '',
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

create table if not exists public.community_bans (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 500),
  banned_by uuid references public.profiles(id) on delete set null,
  banned_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (community_id, user_id)
);

create table if not exists public.community_live_sessions (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  host_id uuid references public.profiles(id) on delete set null,
  host_name text not null default '',
  chat_channel_id uuid references public.community_channels(id) on delete set null,
  room_name text not null unique,
  starts_at timestamptz not null,
  scheduled_minutes int not null default 60 check (scheduled_minutes between 5 and 480),
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  listener_cap int not null default 200 check (listener_cap between 2 and 1000),
  max_speakers int not null default 6 check (max_speakers between 1 and 20),
  live_started_at timestamptz,
  ended_at timestamptz,
  peak_listeners int not null default 0,
  total_attendees int not null default 0,
  recording_status text not null default 'off'
    check (recording_status in ('off', 'starting', 'recording', 'processing', 'ready', 'failed')),
  recording_started_at timestamptz,
  recording_url text,
  recording_duration_seconds int,
  egress_id text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.community_messages (
  id bigint generated always as identity primary key,
  community_id uuid not null references public.communities(id) on delete cascade,
  channel_id uuid not null references public.community_channels(id) on delete cascade,
  live_session_id uuid references public.community_live_sessions(id) on delete set null,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null default '',
  author_avatar_url text,
  author_role text not null default 'member'
    check (author_role in ('admin', 'tutor', 'moderator', 'member')),
  content text not null default '' check (char_length(content) <= 4000),
  attachments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5),
  reply_to_id bigint references public.community_messages(id) on delete set null,
  reply_count int not null default 0 check (reply_count >= 0),
  is_announcement boolean not null default false,
  is_pinned boolean not null default false,
  pinned_by uuid references public.profiles(id) on delete set null,
  pinned_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id) on delete set null,
  delete_reason text not null default '',
  created_at timestamptz not null default now(),
  search_vector tsvector generated always as (to_tsvector('english', content)) stored
);

create table if not exists public.community_reactions (
  community_id uuid not null references public.communities(id) on delete cascade,
  message_id bigint not null references public.community_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.community_mentions (
  community_id uuid not null references public.communities(id) on delete cascade,
  message_id bigint not null references public.community_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.community_thread_follows (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id bigint not null references public.community_messages(id) on delete cascade,
  followed_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create table if not exists public.community_channel_reads (
  community_id uuid not null references public.communities(id) on delete cascade,
  channel_id uuid not null references public.community_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_message_id bigint not null default 0,
  read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  message_id bigint references public.community_messages(id) on delete set null,
  reporter_id uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in ('spam', 'abuse', 'harassment', 'cheating', 'off_topic', 'other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution_note text not null default '' check (char_length(resolution_note) <= 500),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);

create table if not exists public.community_mod_actions (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in (
    'remove_message', 'restore_message', 'purge_message', 'pin_message', 'unpin_message',
    'mute_member', 'unmute_member', 'ban_member', 'unban_member', 'set_role',
    'approve_member', 'reject_member', 'lock_channel', 'unlock_channel',
    'resolve_report', 'dismiss_report'
  )),
  target_user_id uuid references public.profiles(id) on delete set null,
  target_message_id bigint,
  reason text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.community_live_attendance (
  community_id uuid not null references public.communities(id) on delete cascade,
  session_id uuid not null references public.community_live_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_name text not null default '',
  identity text not null default '',
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  left_at timestamptz,
  seconds_listened int not null default 0 check (seconds_listened >= 0),
  was_speaker boolean not null default false,
  speaker_seconds int not null default 0 check (speaker_seconds >= 0),
  primary key (session_id, user_id)
);
create table if not exists public.community_live_hands (
  community_id uuid not null references public.communities(id) on delete cascade,
  session_id uuid not null references public.community_live_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_name text not null default '',
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'rejected', 'withdrawn')),
  raised_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  primary key (session_id, user_id)
);

create table if not exists public.community_notification_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('announcement', 'live_reminder')),
  community_id uuid not null references public.communities(id) on delete cascade,
  message_id bigint references public.community_messages(id) on delete cascade,
  session_id uuid references public.community_live_sessions(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  total_count int not null default 0,
  processed_count int not null default 0,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists community_channels_community_position_idx
  on public.community_channels (community_id, position);
create index if not exists community_members_user_idx
  on public.community_members (user_id, status);
create index if not exists community_members_community_role_idx
  on public.community_members (community_id, role) where role = 'moderator';
create index if not exists community_members_pending_idx
  on public.community_members (community_id, joined_at) where status = 'pending';
create index if not exists community_messages_channel_id_id_idx
  on public.community_messages (channel_id, id desc);
create index if not exists community_messages_reply_to_id_idx
  on public.community_messages (reply_to_id) where reply_to_id is not null;
create index if not exists community_messages_author_created_idx
  on public.community_messages (author_id, created_at desc);
create index if not exists community_messages_search_idx
  on public.community_messages using gin (search_vector);
create index if not exists community_messages_pinned_idx
  on public.community_messages (channel_id, pinned_at desc) where is_pinned and deleted_at is null;
create index if not exists community_reactions_message_idx
  on public.community_reactions (message_id);
create index if not exists community_mentions_user_idx
  on public.community_mentions (user_id, created_at desc);
create index if not exists community_thread_follows_message_idx
  on public.community_thread_follows (message_id);
create index if not exists community_reports_status_idx
  on public.community_reports (community_id, status, created_at desc);
create index if not exists community_live_sessions_community_starts_idx
  on public.community_live_sessions (community_id, starts_at desc);
create index if not exists community_live_attendance_active_idx
  on public.community_live_attendance (session_id, last_seen_at desc);
create index if not exists community_notification_jobs_status_idx
  on public.community_notification_jobs (status, created_at);
-- @mention autocomplete: prefix search on display name. Additive only.
create index if not exists profiles_full_name_lower_idx
  on public.profiles (lower(full_name) text_pattern_ops);

-- ---------------------------------------------------------------------------
-- 3. Helper functions (SECURITY DEFINER so policies never recurse)
-- ---------------------------------------------------------------------------

create or replace function public.community_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.community_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'tutor'));
$$;

create or replace function public.community_is_banned(p_community_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.community_bans b
    where b.community_id = p_community_id and b.user_id = auth.uid()
      and (b.expires_at is null or b.expires_at > now())
  );
$$;

create or replace function public.community_is_muted(p_community_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.community_members m
    where m.community_id = p_community_id and m.user_id = auth.uid()
      and m.muted_until is not null and m.muted_until > now()
  );
$$;

-- Effective role of the caller in a community.
-- 'admin' | 'staff' | 'moderator' | 'member' | 'pending' | 'banned' | 'none'
create or replace function public.community_role(p_community_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when public.community_is_admin() then 'admin'
    when public.community_is_staff() then 'staff'
    when public.community_is_banned(p_community_id) then 'banned'
    else coalesce((
      select case when m.status = 'active' then m.role else m.status end
      from public.community_members m
      where m.community_id = p_community_id and m.user_id = auth.uid()
    ), 'none')
  end;
$$;

create or replace function public.community_can_read(p_community_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.community_role(p_community_id) in ('admin', 'staff', 'moderator', 'member');
$$;

create or replace function public.community_can_moderate(p_community_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.community_role(p_community_id) in ('admin', 'staff', 'moderator');
$$;

-- ---------------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------------

alter table public.communities enable row level security;
alter table public.community_channels enable row level security;
alter table public.community_members enable row level security;
alter table public.community_bans enable row level security;
alter table public.community_messages enable row level security;
alter table public.community_reactions enable row level security;
alter table public.community_mentions enable row level security;
alter table public.community_thread_follows enable row level security;
alter table public.community_channel_reads enable row level security;
alter table public.community_reports enable row level security;
alter table public.community_mod_actions enable row level security;
alter table public.community_live_sessions enable row level security;
alter table public.community_live_attendance enable row level security;
alter table public.community_live_hands enable row level security;
alter table public.community_notification_jobs enable row level security;

-- communities -----------------------------------------------------------------
drop policy if exists "community_communities_read" on public.communities;
create policy "community_communities_read" on public.communities for select to authenticated
  using (not is_archived or public.community_is_staff());

drop policy if exists "community_communities_admin_write" on public.communities;
create policy "community_communities_admin_write" on public.communities
  for all to authenticated
  using (public.community_is_admin())
  with check (public.community_is_admin());

-- channels --------------------------------------------------------------------
drop policy if exists "community_channels_read" on public.community_channels;
create policy "community_channels_read" on public.community_channels for select to authenticated
  using (exists (
    select 1 from public.communities c
    where c.id = community_id and (not c.is_archived or public.community_is_staff())
  ));

drop policy if exists "community_channels_staff_write" on public.community_channels;
create policy "community_channels_staff_write" on public.community_channels
  for all to authenticated
  using (public.community_is_staff())
  with check (public.community_is_staff());

-- members ---------------------------------------------------------------------
drop policy if exists "community_members_read" on public.community_members;
create policy "community_members_read" on public.community_members for select to authenticated
  using (
    user_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

drop policy if exists "community_members_self_join" on public.community_members;
create policy "community_members_self_join" on public.community_members for insert to authenticated
  with check (
    user_id = auth.uid()
    and role = 'member'
    and exists (
      select 1 from public.communities c
      where c.id = community_id
        and not c.is_archived
        and not public.community_is_banned(community_id)
        and (c.join_policy = 'open' or status = 'pending' or public.community_is_staff())
    )
  );

drop policy if exists "community_members_self_or_moderator_update" on public.community_members;
create policy "community_members_self_or_moderator_update" on public.community_members
  for update to authenticated
  using (
    user_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  )
  with check (
    user_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

drop policy if exists "community_members_self_leave" on public.community_members;
create policy "community_members_self_leave" on public.community_members for delete to authenticated
  using (
    user_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

-- bans ------------------------------------------------------------------------
drop policy if exists "community_bans_read" on public.community_bans;
create policy "community_bans_read" on public.community_bans for select to authenticated
  using (
    user_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

drop policy if exists "community_bans_moderator_write" on public.community_bans;
create policy "community_bans_moderator_write" on public.community_bans
  for all to authenticated
  using (
    public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  )
  with check (
    public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

-- messages --------------------------------------------------------------------
drop policy if exists "community_messages_member_read" on public.community_messages;
create policy "community_messages_member_read" on public.community_messages
  for select to authenticated
  using (public.community_can_read(community_id));

drop policy if exists "community_messages_member_insert" on public.community_messages;
create policy "community_messages_member_insert" on public.community_messages
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and is_pinned = false
    and deleted_at is null
    and public.community_can_read(community_id)
    and (public.community_is_staff() or not public.community_is_muted(community_id))
    and exists (
      select 1 from public.community_channels c
      where c.id = channel_id and c.community_id = community_id
        and not c.is_archived and not c.is_locked
    )
    and (
      public.community_is_staff()
      or exists (select 1 from public.community_channels c where c.id = channel_id and c.kind <> 'announcements')
    )
    and (is_announcement = false or public.community_is_staff())
  );

drop policy if exists "community_messages_author_or_moderator_update" on public.community_messages;
create policy "community_messages_author_or_moderator_update" on public.community_messages
  for update to authenticated
  using (
    (author_id = auth.uid() and deleted_at is null)
    or public.community_can_moderate(community_id)
  )
  with check (
    -- The USING clause already restricts authors to rows that are not deleted yet,
    -- so allowing deleted_at here only permits the one-way soft delete.
    (author_id = auth.uid() and is_pinned = false and is_announcement = false)
    or public.community_can_moderate(community_id)
  );

-- Staff may hard-delete (purge) messages; the purge function writes the audit row first.
drop policy if exists "community_messages_staff_delete" on public.community_messages;
create policy "community_messages_staff_delete" on public.community_messages
  for delete to authenticated
  using (public.community_is_staff());

-- reactions -------------------------------------------------------------------
drop policy if exists "community_reactions_member_read" on public.community_reactions;
create policy "community_reactions_member_read" on public.community_reactions
  for select to authenticated
  using (public.community_can_read(community_id));

drop policy if exists "community_reactions_member_insert" on public.community_reactions;
create policy "community_reactions_member_insert" on public.community_reactions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.community_can_read(community_id)
  );

drop policy if exists "community_reactions_self_delete" on public.community_reactions;
create policy "community_reactions_self_delete" on public.community_reactions
  for delete to authenticated
  using (user_id = auth.uid());

-- mentions (written only by the send function, on behalf of the author) -------
drop policy if exists "community_mentions_read" on public.community_mentions;
create policy "community_mentions_read" on public.community_mentions
  for select to authenticated
  using (public.community_can_read(community_id));

drop policy if exists "community_mentions_author_insert" on public.community_mentions;
create policy "community_mentions_author_insert" on public.community_mentions
  for insert to authenticated
  with check (
    public.community_can_read(community_id)
    and exists (
      select 1 from public.community_messages m
      where m.id = message_id and m.author_id = auth.uid() and m.community_id = community_id
    )
  );

-- thread follows --------------------------------------------------------------
drop policy if exists "community_thread_follows_self" on public.community_thread_follows;
create policy "community_thread_follows_self" on public.community_thread_follows
  for all to authenticated
  using (user_id = auth.uid() and public.community_can_read(community_id))
  with check (user_id = auth.uid() and public.community_can_read(community_id));

-- channel read state ----------------------------------------------------------
drop policy if exists "community_channel_reads_self" on public.community_channel_reads;
create policy "community_channel_reads_self" on public.community_channel_reads
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and last_read_message_id >= 0);

-- reports ---------------------------------------------------------------------
drop policy if exists "community_reports_read" on public.community_reports;
create policy "community_reports_read" on public.community_reports
  for select to authenticated
  using (
    reporter_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

drop policy if exists "community_reports_member_insert" on public.community_reports;
create policy "community_reports_member_insert" on public.community_reports
  for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and public.community_can_read(community_id)
  );

drop policy if exists "community_reports_moderator_update" on public.community_reports;
create policy "community_reports_moderator_update" on public.community_reports
  for update to authenticated
  using (reporter_id = auth.uid() or public.community_can_moderate(community_id))
  with check (reporter_id = auth.uid() or public.community_can_moderate(community_id));

-- Reporters may only amend the reason/details of their own report.
create or replace function public.community_reports_guard_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.status is distinct from new.status or old.resolved_by is distinct from new.resolved_by
      or old.resolved_at is distinct from new.resolved_at or old.resolution_note is distinct from new.resolution_note
      or old.reporter_id is distinct from new.reporter_id or old.community_id is distinct from new.community_id)
     and not public.community_can_moderate(new.community_id) then
    raise exception 'Only moderators can resolve reports' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists community_reports_guard_update_trg on public.community_reports;
create trigger community_reports_guard_update_trg
  before update on public.community_reports
  for each row execute function public.community_reports_guard_update();

-- moderation audit ------------------------------------------------------------
drop policy if exists "community_mod_actions_moderator" on public.community_mod_actions;
create policy "community_mod_actions_moderator" on public.community_mod_actions
  for select to authenticated
  using (
    public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

drop policy if exists "community_mod_actions_moderator_insert" on public.community_mod_actions;
create policy "community_mod_actions_moderator_insert" on public.community_mod_actions
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and public.community_can_moderate(community_id)
  );

-- live sessions ---------------------------------------------------------------
drop policy if exists "community_live_sessions_read" on public.community_live_sessions;
create policy "community_live_sessions_read" on public.community_live_sessions
  for select to authenticated
  using (public.community_can_read(community_id));

drop policy if exists "community_live_sessions_staff_write" on public.community_live_sessions;
create policy "community_live_sessions_staff_write" on public.community_live_sessions
  for all to authenticated
  using (public.community_is_staff())
  with check (public.community_is_staff());

drop policy if exists "community_live_attendance_read" on public.community_live_attendance;
create policy "community_live_attendance_read" on public.community_live_attendance
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.community_can_moderate(community_id)
  );

drop policy if exists "community_live_attendance_self_upsert" on public.community_live_attendance;
create policy "community_live_attendance_self_upsert" on public.community_live_attendance
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.community_can_read(community_id)
  );

drop policy if exists "community_live_attendance_self_update" on public.community_live_attendance;
create policy "community_live_attendance_self_update" on public.community_live_attendance
  for update to authenticated
  using (user_id = auth.uid() or public.community_can_moderate(community_id))
  with check (user_id = auth.uid() or public.community_can_moderate(community_id));

drop policy if exists "community_live_hands_read" on public.community_live_hands;
create policy "community_live_hands_read" on public.community_live_hands
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.community_can_moderate(community_id)
  );

drop policy if exists "community_live_hands_self_insert" on public.community_live_hands;
create policy "community_live_hands_self_insert" on public.community_live_hands
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status in ('waiting', 'withdrawn')
    and public.community_can_read(community_id)
  );

drop policy if exists "community_live_hands_update" on public.community_live_hands;
create policy "community_live_hands_update" on public.community_live_hands
  for update to authenticated
  using (
    -- Owners may re-raise (update) their own row from any state; WITH CHECK keeps
    -- the only states a non-host may write to waiting/withdrawn.
    user_id = auth.uid()
    or public.community_can_moderate(community_id)
  )
  with check (
    (user_id = auth.uid() and status in ('waiting', 'withdrawn'))
    or public.community_can_moderate(community_id)
  );

-- notification jobs: service role only (no policies for client roles) --------

revoke all on public.communities from anon;
revoke all on public.community_channels from anon;
revoke all on public.community_members from anon;
revoke all on public.community_bans from anon;
revoke all on public.community_messages from anon;
revoke all on public.community_reactions from anon;
revoke all on public.community_mentions from anon;
revoke all on public.community_thread_follows from anon;
revoke all on public.community_channel_reads from anon;
revoke all on public.community_reports from anon;
revoke all on public.community_mod_actions from anon;
revoke all on public.community_live_sessions from anon;
revoke all on public.community_live_attendance from anon;
revoke all on public.community_live_hands from anon;
revoke all on public.community_notification_jobs from anon;
revoke all on public.community_notification_jobs from authenticated;


-- ---------------------------------------------------------------------------
-- 5. Message view (single place for the API row shape)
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
           where f.message_id = coalesce(m.reply_to_id, m.id) and f.user_id = auth.uid()) as followed_by_me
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
-- 6. Triggers
-- ---------------------------------------------------------------------------

-- Snapshot the author's display name and role at post time.
create or replace function public.community_messages_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_channel public.community_channels;
  v_name text;
  v_avatar text;
  a jsonb;
begin
  if new.author_id is null or new.author_id <> auth.uid() then
    raise exception 'You can only post as yourself' using errcode = '42501';
  end if;

  select * into v_channel from public.community_channels where id = new.channel_id;
  if not found or v_channel.community_id <> new.community_id then
    raise exception 'Channel does not belong to this community' using errcode = '23514';
  end if;

  v_role := public.community_role(new.community_id);
  if v_role not in ('admin', 'staff', 'moderator', 'member') then
    raise exception 'You are not an active member of this community' using errcode = '42501';
  end if;

  new.author_role := case v_role
    when 'admin' then 'admin' when 'staff' then 'tutor' when 'moderator' then 'moderator' else 'member' end;

  select full_name, avatar_url into v_name, v_avatar from public.profiles where id = new.author_id;
  new.author_name := coalesce(nullif(trim(v_name), ''), 'Member');
  new.author_avatar_url := v_avatar;

  -- Attachment validation (shape only; the API route also enforces the R2 prefix).
  for a in select * from jsonb_array_elements(new.attachments) loop
    if jsonb_typeof(a) <> 'object'
       or coalesce(a->>'kind', '') not in ('image', 'file', 'audio')
       or coalesce(a->>'url', '') !~ '^https://'
       or char_length(coalesce(a->>'url', '')) > 2048
       or char_length(coalesce(a->>'name', '')) > 200
       or char_length(coalesce(a->>'mime', '')) > 100
       or coalesce((a->>'size')::bigint, 0) < 0
       or coalesce((a->>'size')::bigint, 0) > 26214400 then
      raise exception 'Invalid attachment metadata' using errcode = '23514';
    end if;
  end loop;

  if v_channel.kind <> 'live' then
    new.live_session_id := null;
  end if;

  return new;
end $$;

drop trigger if exists community_messages_before_insert_trg on public.community_messages;
create trigger community_messages_before_insert_trg
  before insert on public.community_messages
  for each row execute function public.community_messages_before_insert();

-- Authors may only change content/attachments (and soft-delete their own row).
create or replace function public.community_messages_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_is_moderator boolean := public.community_can_moderate(new.community_id);
begin
  if old.id <> new.id or old.community_id <> new.community_id or old.channel_id <> new.channel_id
     or old.author_id <> new.author_id or old.created_at <> new.created_at
     or old.author_name <> new.author_name or old.author_role <> new.author_role then
    raise exception 'Message identity cannot be changed' using errcode = '42501';
  end if;
  if not v_is_moderator and current_setting('sba.community_system', true) is distinct from 'on' then
    if old.reply_to_id is not null and old.reply_to_id <> new.reply_to_id then
      raise exception 'Cannot move a reply' using errcode = '42501';
    end if;
    if new.reply_count <> old.reply_count then
      raise exception 'reply_count is maintained by the system' using errcode = '42501';
    end if;
  end if;
  if new.content is distinct from old.content or new.attachments is distinct from old.attachments then
    if new.deleted_at is null then new.edited_at := coalesce(new.edited_at, now()); end if;
  end if;
  return new;
end $$;

drop trigger if exists community_messages_before_update_trg on public.community_messages;
create trigger community_messages_before_update_trg
  before update on public.community_messages
  for each row execute function public.community_messages_before_update();

-- Cross-user counters are maintained here (table owner) because RLS correctly
-- stops a replier from UPDATE-ing somebody else's message row.
create or replace function public.community_messages_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('sba.community_system', 'on', true);
  update public.community_channels
     set last_message_at = greatest(coalesce(last_message_at, '-infinity'::timestamptz), new.created_at),
         last_message_id = greatest(coalesce(last_message_id, 0), new.id)
   where id = new.channel_id;
  if new.reply_to_id is not null then
    update public.community_messages set reply_count = reply_count + 1 where id = new.reply_to_id;
  end if;
  return new;
end $$;

drop trigger if exists community_messages_after_insert_trg on public.community_messages;
create trigger community_messages_after_insert_trg
  after insert on public.community_messages
  for each row execute function public.community_messages_after_insert();

-- Soft deletes (author or moderator) also release the parent's reply_count.
create or replace function public.community_messages_after_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null and new.reply_to_id is not null then
    perform set_config('sba.community_system', 'on', true);
    update public.community_messages set reply_count = greatest(reply_count - 1, 0) where id = new.reply_to_id;
  end if;
  return new;
end $$;

drop trigger if exists community_messages_after_update_trg on public.community_messages;
create trigger community_messages_after_update_trg
  after update on public.community_messages
  for each row execute function public.community_messages_after_update();

-- Keep parent reply_count consistent on hard delete.
create or replace function public.community_messages_after_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.reply_to_id is not null then
    update public.community_messages
       set reply_count = greatest(reply_count - 1, 0)
     where id = old.reply_to_id;
  end if;
  return old;
end $$;

drop trigger if exists community_messages_after_delete_trg on public.community_messages;
create trigger community_messages_after_delete_trg
  after delete on public.community_messages
  for each row execute function public.community_messages_after_delete();

-- Denormalised community_id on child rows.
create or replace function public.community_fill_community_id() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_community uuid;
  v_deleted boolean;
begin
  if TG_TABLE_NAME = 'community_reactions' then
    select community_id, deleted_at is not null into v_community, v_deleted
      from public.community_messages where id = new.message_id;
    if v_community is null or v_deleted then
      raise exception 'Cannot react to a deleted message' using errcode = 'P0002';
    end if;
  elsif TG_TABLE_NAME = 'community_channel_reads' then
    select community_id into v_community from public.community_channels where id = new.channel_id;
    if new.channel_id is not null and v_community is null then
      raise exception 'Unknown channel' using errcode = '23503';
    end if;
  elsif TG_TABLE_NAME = 'community_reports' then
    if new.message_id is null then
      v_community := new.community_id;
    else
      select community_id into v_community from public.community_messages where id = new.message_id;
      if v_community is null then
        raise exception 'Unknown message' using errcode = '23503';
      end if;
    end if;
  elsif TG_TABLE_NAME = 'community_live_hands' or TG_TABLE_NAME = 'community_live_attendance' then
    select community_id into v_community from public.community_live_sessions where id = new.session_id;
    if v_community is null then
      raise exception 'Unknown live session' using errcode = '23503';
    end if;
    -- Hands and attendance carry a name snapshot. A member can always read
    -- their own profile; cross-user inserts (by staff) are filled below.
    if TG_TABLE_NAME = 'community_live_hands' or TG_TABLE_NAME = 'community_live_attendance' then
      if new.user_name is null or new.user_name = '' then
        select coalesce(full_name, 'Member') into new.user_name from public.profiles where id = new.user_id;
      end if;
    end if;
  end if;
  new.community_id := v_community;
  return new;
end $$;

drop trigger if exists community_reactions_fill_trg on public.community_reactions;
create trigger community_reactions_fill_trg before insert on public.community_reactions
  for each row execute function public.community_fill_community_id();
drop trigger if exists community_channel_reads_fill_trg on public.community_channel_reads;
create trigger community_channel_reads_fill_trg before insert or update on public.community_channel_reads
  for each row execute function public.community_fill_community_id();
drop trigger if exists community_reports_fill_trg on public.community_reports;
create trigger community_reports_fill_trg before insert or update on public.community_reports
  for each row execute function public.community_fill_community_id();
drop trigger if exists community_live_hands_fill_trg on public.community_live_hands;
create trigger community_live_hands_fill_trg before insert or update on public.community_live_hands
  for each row execute function public.community_fill_community_id();
drop trigger if exists community_live_attendance_fill_trg on public.community_live_attendance;
create trigger community_live_attendance_fill_trg before insert or update on public.community_live_attendance
  for each row execute function public.community_fill_community_id();

-- Members may only change their own notification preferences.
create or replace function public.community_members_guard_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.status <> new.status or old.role <> new.role)
     and not (public.community_can_moderate(new.community_id) or auth.uid() is null) then
    raise exception 'Only moderators can change membership status' using errcode = '42501';
  end if;
  if old.user_id <> new.user_id or old.community_id <> new.community_id then
    raise exception 'Membership identity cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists community_members_guard_update_trg on public.community_members;
create trigger community_members_guard_update_trg
  before update on public.community_members
  for each row execute function public.community_members_guard_update();

-- Moderators cannot sanction platform staff or themselves.
create or replace function public.community_bans_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_target_role text;
begin
  if new.user_id = auth.uid() then
    raise exception 'You cannot ban yourself' using errcode = '42501';
  end if;
  select role into v_target_role from public.profiles where id = new.user_id;
  if v_target_role in ('admin', 'tutor') and not public.community_is_admin() then
    raise exception 'Only an administrator can ban a tutor or administrator' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists community_bans_guard_trg on public.community_bans;
create trigger community_bans_guard_trg
  before insert or update on public.community_bans
  for each row execute function public.community_bans_guard();

create or replace function public.community_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists communities_touch_updated_at_trg on public.communities;
create trigger communities_touch_updated_at_trg before update on public.communities
  for each row execute function public.community_touch_updated_at();
drop trigger if exists community_notification_jobs_touch_trg on public.community_notification_jobs;
create trigger community_notification_jobs_touch_trg before update on public.community_notification_jobs
  for each row execute function public.community_touch_updated_at();

-- New students automatically receive the default communities.
create or replace function public.community_auto_join_new_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'student' then
    insert into public.community_members (community_id, user_id, status)
    select id, new.id, 'active' from public.communities
     where auto_join_new_students and not is_archived
    on conflict (community_id, user_id) do nothing;
    insert into public.community_channel_reads (channel_id, user_id, last_read_message_id)
    select c.id, new.id, 0
    from public.community_channels c
    join public.communities cm on cm.id = c.community_id and cm.auto_join_new_students and not cm.is_archived
    on conflict (channel_id, user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists community_auto_join_new_profile_trg on public.profiles;
create trigger community_auto_join_new_profile_trg
  after insert on public.profiles
  for each row execute function public.community_auto_join_new_profile();

-- ---------------------------------------------------------------------------
-- 7. Membership + read state
-- ---------------------------------------------------------------------------

-- Seed "everything before now is read" for a member. SECURITY DEFINER because a
-- moderator approving a join request must seed rows for *another* user; the
-- explicit check below keeps everyone else out.
create or replace function public.community_seed_channel_reads(p_community_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is distinct from p_user_id and not public.community_can_moderate(p_community_id) then
    raise exception 'Only moderators can manage read state for other members' using errcode = '42501';
  end if;
  insert into public.community_channel_reads (channel_id, user_id, last_read_message_id)
  select c.id, p_user_id,
         coalesce((select max(m.id) from public.community_messages m where m.channel_id = c.id), 0)
  from public.community_channels c
  where c.community_id = p_community_id and not c.is_archived
  on conflict (channel_id, user_id) do nothing;
end $$;

create or replace function public.community_join(p_community_id uuid)
returns text
language plpgsql security invoker set search_path = public as $$
declare
  v_community public.communities;
  v_status text;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_community from public.communities where id = p_community_id;
  if not found or v_community.is_archived then
    raise exception 'Community not found' using errcode = 'P0002';
  end if;
  if public.community_is_banned(p_community_id) then
    raise exception 'You are banned from this community' using errcode = '42501';
  end if;

  insert into public.community_members (community_id, user_id, status)
  values (p_community_id, auth.uid(),
          case when v_community.join_policy = 'open' or public.community_is_staff() then 'active' else 'pending' end)
  on conflict (community_id, user_id) do nothing
  returning status into v_status;

  if v_status is null then
    select status into v_status from public.community_members
     where community_id = p_community_id and user_id = auth.uid();
    -- Community policy switched from approval to open: activate pending members.
    if v_status = 'pending' and v_community.join_policy = 'open' then
      update public.community_members set status = 'active'
       where community_id = p_community_id and user_id = auth.uid();
      v_status := 'active';
    end if;
  end if;

  if v_status = 'active' then
    perform public.community_seed_channel_reads(p_community_id, auth.uid());
  end if;
  return v_status;
end $$;

create or replace function public.community_leave(p_community_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  delete from public.community_thread_follows
   where community_id = p_community_id and user_id = auth.uid();
  delete from public.community_channel_reads
   where community_id = p_community_id and user_id = auth.uid();
  delete from public.community_members
   where community_id = p_community_id and user_id = auth.uid() and role = 'member';
end $$;

create or replace function public.community_channel_mark_read(p_channel_id uuid, p_message_id bigint)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_max bigint;
begin
  select coalesce(max(id), 0) into v_max from public.community_messages where channel_id = p_channel_id;
  insert into public.community_channel_reads (channel_id, user_id, last_read_message_id)
  values (p_channel_id, auth.uid(), least(greatest(p_message_id, 0), v_max))
  on conflict (channel_id, user_id) do update
     set last_read_message_id = greatest(public.community_channel_reads.last_read_message_id, excluded.last_read_message_id),
         read_at = case when excluded.last_read_message_id > public.community_channel_reads.last_read_message_id then now() else public.community_channel_reads.read_at end
   where excluded.last_read_message_id > public.community_channel_reads.last_read_message_id;
end $$;

-- Unread counts per channel for the caller, capped to keep the query cheap.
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
       select 1 from public.community_mentions mi
        where mi.user_id = auth.uid()
          and mi.message_id > coalesce(r.last_read_message_id, 0)
          and mi.community_id = c.community_id
        limit 100) y)
  from public.community_channels c
  join public.community_members me
    on me.community_id = c.community_id and me.user_id = auth.uid() and me.status = 'active'
   and not public.community_is_banned(c.community_id)
  left join public.community_channel_reads r
    on r.channel_id = c.id and r.user_id = auth.uid()
  where not c.is_archived
$$;

-- Optional one-off backfill: give existing students the default memberships.
-- Not run automatically. Call once with the service role if you want every
-- existing student pre-joined (e.g. before sending an announcement job).
create or replace function public.community_backfill_default_memberships(p_batch int default 2000)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int := 0;
begin
  with inserted as (
    insert into public.community_members (community_id, user_id, status)
    select c.id, p.id, 'active'
    from public.communities c
    cross join lateral (
      select id from public.profiles pr
      where pr.role = 'student'
        and not exists (select 1 from public.community_members m where m.community_id = c.id and m.user_id = pr.id)
      limit greatest(1, least(p_batch, 5000))
    ) p
    where c.auto_join_new_students and not c.is_archived
    on conflict (community_id, user_id) do nothing
    returning 1
  )
  select count(*) into v_count from inserted;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Messaging
-- ---------------------------------------------------------------------------

-- Resolve who should be notified about a message. SECURITY DEFINER because
-- membership and thread-follow rows of *other* users are (correctly) hidden
-- from the sender by RLS. The explicit checks keep it to: the sender itself,
-- in communities it belongs to. Only user ids are returned, never profile data.
create or replace function public.community_resolve_notify_targets(
  p_community_id uuid, p_sender uuid, p_root_message_id bigint, p_parent_author_id uuid, p_mention_candidates uuid[]
)
returns table (mention_ids uuid[], notify_ids uuid[])
language plpgsql security definer set search_path = public as $$
declare
  v_mentions uuid[];
  v_notify uuid[];
begin
  if auth.uid() is distinct from p_sender or not public.community_can_read(p_community_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct t.user_id), '{}'::uuid[]) into v_mentions
  from (
    select m.user_id from public.community_members m
    where m.community_id = p_community_id and m.status = 'active'
      and m.user_id <> p_sender and m.user_id = any(coalesce(p_mention_candidates, '{}'))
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
            where f.message_id = p_root_message_id and f.user_id <> p_sender
              and not exists (select 1 from public.community_bans b where b.community_id = p_community_id
                               and b.user_id = f.user_id and (b.expires_at is null or b.expires_at > now()))
            limit 200
         ) f
       ), '{}'::uuid[])
  ) x
  where not exists (select 1 from public.community_bans b where b.community_id = p_community_id
                     and b.user_id = x and (b.expires_at is null or b.expires_at > now()));

  return query select v_mentions, v_notify;
end $$;

create or replace function public.community_send_message(
  p_channel_id uuid,
  p_content text,
  p_attachments jsonb default '[]'::jsonb,
  p_reply_to_id bigint default null,
  p_mention_user_ids uuid[] default '{}',
  p_live_session_id uuid default null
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
  v_notify uuid[];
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

  -- Content rules
  if jsonb_typeof(v_attachments) <> 'array' or jsonb_array_length(v_attachments) > 5 then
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
    (community_id, channel_id, live_session_id, author_id, content, attachments, reply_to_id, is_announcement)
  values
    (v_channel.community_id, p_channel_id,
     case when v_channel.kind = 'live' then p_live_session_id end,
     auth.uid(), v_content, v_attachments, p_reply_to_id, v_channel.kind = 'announcements')
  returning id into v_id;

  -- Mentions + parent author + thread followers are resolved with definer rights.
  select mention_ids, notify_ids into v_mentions, v_notify from public.community_resolve_notify_targets(
    v_channel.community_id, auth.uid(), v_root, v_parent.author_id, coalesce(p_mention_user_ids, '{}'));

  if cardinality(v_mentions) > 0 then
    insert into public.community_mentions (community_id, message_id, user_id)
    select v_channel.community_id, v_id, unnest(v_mentions)
    on conflict do nothing;
  end if;

  select jsonb_build_object('message', to_jsonb(v), 'notify_user_ids', to_jsonb(v_notify))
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
  if char_length(v_content) = 0 and jsonb_array_length(v_attachments) = 0 then
    raise exception 'Message cannot be empty' using errcode = '22023';
  end if;
  if char_length(v_content) > 4000 then
    raise exception 'Message is too long (4,000 characters max)' using errcode = '22023';
  end if;
  if jsonb_typeof(v_attachments) <> 'array' or jsonb_array_length(v_attachments) > 5 then
    raise exception 'A message can have at most 5 attachments' using errcode = '22023';
  end if;

  update public.community_messages
     set content = v_content, attachments = v_attachments, edited_at = now()
   where id = p_message_id
  returning * into v_msg;

  return (select jsonb_build_object('message', to_jsonb(v)) from public.community_message_view v where v.id = p_message_id);
end $$;

-- Soft delete. Authors can remove their own messages; moderators can remove any.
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

  if v_msg.is_pinned then
    update public.community_messages set is_pinned = false, pinned_by = null, pinned_at = null where id = p_message_id;
  end if;

  if v_msg.author_id <> auth.uid() then
    insert into public.community_mod_actions (community_id, actor_id, action, target_user_id, target_message_id, reason)
    values (v_msg.community_id, auth.uid(), 'remove_message', v_msg.author_id, p_message_id, left(coalesce(p_reason, ''), 300));
  end if;
  return jsonb_build_object('id', p_message_id, 'deleted', true, 'channel_id', v_msg.channel_id);
end $$;

create or replace function public.community_set_reaction(p_message_id bigint, p_emoji text, p_active boolean)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
begin
  select * into v_msg from public.community_messages where id = p_message_id and deleted_at is null;
  if not found then raise exception 'Message not found' using errcode = 'P0002'; end if;
  if p_emoji is null or char_length(p_emoji) not between 1 and 16 then
    raise exception 'Invalid reaction' using errcode = '22023';
  end if;

  if p_active then
    insert into public.community_reactions (message_id, user_id, emoji) values (p_message_id, auth.uid(), p_emoji)
    on conflict do nothing;
  else
    delete from public.community_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji;
  end if;
  return (select jsonb_build_object('id', v.id, 'reactions', v.reactions, 'my_reactions', v.my_reactions)
            from public.community_message_view v where v.id = p_message_id);
end $$;

create or replace function public.community_set_pin(p_message_id bigint, p_pinned boolean)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
  v_count int;
begin
  select * into v_msg from public.community_messages where id = p_message_id and deleted_at is null;
  if not found then raise exception 'Message not found' using errcode = 'P0002'; end if;
  if not public.community_can_moderate(v_msg.community_id) then
    raise exception 'Only moderators can pin messages' using errcode = '42501';
  end if;
  if p_pinned then
    select count(*) into v_count from public.community_messages where channel_id = v_msg.channel_id and is_pinned and deleted_at is null;
    if v_count >= 10 and not v_msg.is_pinned then
      raise exception 'A channel can have at most 10 pinned messages' using errcode = '22023';
    end if;
    update public.community_messages set is_pinned = true, pinned_by = auth.uid(), pinned_at = now() where id = p_message_id;
  else
    update public.community_messages set is_pinned = false, pinned_by = null, pinned_at = null where id = p_message_id;
  end if;
  insert into public.community_mod_actions (community_id, actor_id, action, target_message_id)
  values (v_msg.community_id, auth.uid(), case when p_pinned then 'pin_message' else 'unpin_message' end, p_message_id);
  return jsonb_build_object('id', p_message_id, 'is_pinned', p_pinned);
end $$;

create or replace function public.community_set_follow(p_message_id bigint, p_following boolean)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
  v_root bigint;
begin
  select * into v_msg from public.community_messages where id = p_message_id and deleted_at is null;
  if not found then raise exception 'Message not found' using errcode = 'P0002'; end if;
  if not public.community_can_read(v_msg.community_id) then
    raise exception 'Not a member of this community' using errcode = '42501';
  end if;
  v_root := coalesce(v_msg.reply_to_id, v_msg.id);
  if p_following then
    insert into public.community_thread_follows (community_id, user_id, message_id)
    values (v_msg.community_id, auth.uid(), v_root) on conflict do nothing;
  else
    delete from public.community_thread_follows where user_id = auth.uid() and message_id = v_root;
  end if;
  return jsonb_build_object('message_id', v_root, 'following', p_following);
end $$;

create or replace function public.community_report_message(p_message_id bigint, p_reason text, p_details text default '')
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
  v_id uuid;
begin
  select * into v_msg from public.community_messages where id = p_message_id;
  if not found then raise exception 'Message not found' using errcode = 'P0002'; end if;
  if p_reason is null or p_reason not in ('spam', 'abuse', 'harassment', 'cheating', 'off_topic', 'other') then
    raise exception 'Invalid report reason' using errcode = '22023';
  end if;
  insert into public.community_reports (community_id, message_id, reporter_id, reason, details)
  values (v_msg.community_id, p_message_id, auth.uid(), p_reason, left(coalesce(p_details, ''), 1000))
  on conflict (message_id, reporter_id) do update set reason = excluded.reason, details = excluded.details
  returning id into v_id;
  return v_id;
end $$;

-- Messages page (newest-first before a cursor, or incremental after a cursor).
create or replace function public.community_messages_list(
  p_channel_id uuid,
  p_before_id bigint default null,
  p_after_id bigint default null,
  p_limit int default 50
)
returns setof public.community_message_view
language sql stable security invoker set search_path = public as $$
  select v.* from public.community_message_view v
  where v.channel_id = p_channel_id
    and (p_before_id is null or v.id < p_before_id)
    and (p_after_id is null or v.id > p_after_id)
  order by v.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

create or replace function public.community_messages_thread(p_message_id bigint, p_before_id bigint default null, p_limit int default 50)
returns setof public.community_message_view
language sql stable security invoker set search_path = public as $$
  select v.* from public.community_message_view v
  where v.id = p_message_id
     or (v.reply_to_id = p_message_id and (p_before_id is null or v.id < p_before_id))
  order by v.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

create or replace function public.community_pinned_messages(p_channel_id uuid)
returns setof public.community_message_view
language sql stable security invoker set search_path = public as $$
  select v.* from public.community_message_view v
  where v.channel_id = p_channel_id and v.is_pinned
  order by v.pinned_at desc
$$;

create or replace function public.community_search(p_community_id uuid, p_query text, p_offset int default 0, p_limit int default 30)
returns setof public.community_message_view
language sql stable security invoker set search_path = public as $$
  select v.* from public.community_message_view v
  join public.community_messages m on m.id = v.id
  where v.community_id = p_community_id
    and m.search_vector @@ websearch_to_tsquery('english', left(trim(p_query), 200))
  order by ts_rank(m.search_vector, websearch_to_tsquery('english', left(trim(p_query), 200))) desc, v.id desc
  offset least(greatest(coalesce(p_offset, 0), 0), 500)
  limit least(greatest(coalesce(p_limit, 30), 1), 50)
$$;

-- Pending join requests with display names (moderators/staff only).
create or replace function public.community_pending_requests(p_community_id uuid)
returns table (user_id uuid, full_name text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, coalesce(pr.full_name, 'Student'), m.joined_at
  from public.community_members m
  left join public.profiles pr on pr.id = m.user_id
  where m.community_id = p_community_id and m.status = 'pending'
    and public.community_can_moderate(p_community_id)
  order by m.joined_at
  limit 100
$$;

-- Minimal, scoped directory for member lists and @mention autocomplete.
-- Exposes only id, display name and avatar of people who share a community
-- with the caller. Emails and phone numbers are never exposed.
create or replace function public.community_member_search(p_community_id uuid, p_query text default '', p_offset int default 0, p_limit int default 20)
returns table (user_id uuid, full_name text, avatar_url text, member_role text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  -- Caller must be an active member of this community (checked in the WHERE below).
  select m.user_id, coalesce(pr.full_name, 'Member'), pr.avatar_url, m.role, m.joined_at
  from public.community_members m
  join public.profiles pr on pr.id = m.user_id
  where m.community_id = p_community_id and m.status = 'active'
    and public.community_can_read(p_community_id)
    and (p_query = '' or lower(pr.full_name) like lower(left(trim(p_query), 50)) || '%')
    and m.user_id <> auth.uid()
  order by case when m.role = 'moderator' then 0 else 1 end, lower(pr.full_name), m.user_id
  offset least(greatest(coalesce(p_offset, 0), 0), 5000)
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

-- ---------------------------------------------------------------------------
-- 9. Moderation (staff + community moderators)
-- ---------------------------------------------------------------------------

create or replace function public.community_member_set_role(p_community_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_actor text := public.community_role(p_community_id);
begin
  if v_actor not in ('admin', 'staff', 'moderator') then
    raise exception 'Only moderators can change member roles' using errcode = '42501';
  end if;
  if p_role not in ('member', 'moderator') then
    raise exception 'Invalid role' using errcode = '22023';
  end if;
  -- Moderators cannot promote or demote other moderators; only staff can.
  if v_actor = 'moderator' and exists (
    select 1 from public.community_members where community_id = p_community_id and user_id = p_user_id and role = 'moderator'
  ) then
    raise exception 'Only tutors and administrators can change moderator roles' using errcode = '42501';
  end if;
  if v_actor = 'moderator' and p_role = 'moderator' then
    raise exception 'Only tutors and administrators can promote moderators' using errcode = '42501';
  end if;
  if not exists (select 1 from public.community_members where community_id = p_community_id and user_id = p_user_id and status = 'active') then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  update public.community_members set role = p_role where community_id = p_community_id and user_id = p_user_id;
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id, reason)
  values (p_community_id, auth.uid(), 'set_role', p_user_id, p_role);
end $$;

create or replace function public.community_member_decide(p_community_id uuid, p_user_id uuid, p_approve boolean)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_community public.communities;
  v_member public.community_members;
begin
  if not public.community_can_moderate(p_community_id) then
    raise exception 'Only moderators can approve members' using errcode = '42501';
  end if;
  select * into v_member from public.community_members where community_id = p_community_id and user_id = p_user_id;
  if not found or v_member.status <> 'pending' then
    raise exception 'No pending request for this member' using errcode = 'P0002';
  end if;
  if p_approve then
    update public.community_members set status = 'active' where community_id = p_community_id and user_id = p_user_id;
    perform public.community_seed_channel_reads(p_community_id, p_user_id);
  else
    delete from public.community_members where community_id = p_community_id and user_id = p_user_id;
  end if;
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id)
  values (p_community_id, auth.uid(), case when p_approve then 'approve_member' else 'reject_member' end, p_user_id);
end $$;

create or replace function public.community_mute_member(p_community_id uuid, p_user_id uuid, p_minutes int, p_reason text default '')
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_actor text := public.community_role(p_community_id);
begin
  if v_actor not in ('admin', 'staff', 'moderator') then
    raise exception 'Only moderators can mute members' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 43200 then
    raise exception 'Mute duration must be between 1 minute and 30 days' using errcode = '22023';
  end if;
  if v_actor = 'moderator' and p_minutes > 10080 then
    raise exception 'Moderators can mute for at most 7 days' using errcode = '22023';
  end if;
  if not exists (select 1 from public.community_members where community_id = p_community_id and user_id = p_user_id and role = 'member') then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  update public.community_members
     set muted_until = now() + make_interval(mins => p_minutes), mute_reason = left(coalesce(p_reason, ''), 300)
   where community_id = p_community_id and user_id = p_user_id;
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id, reason)
  values (p_community_id, auth.uid(), 'mute_member', p_user_id, left(coalesce(p_reason, ''), 300) || ' (' || p_minutes || ' min)');
end $$;

create or replace function public.community_unmute_member(p_community_id uuid, p_user_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not public.community_can_moderate(p_community_id) then
    raise exception 'Only moderators can unmute members' using errcode = '42501';
  end if;
  update public.community_members set muted_until = null, mute_reason = '' where community_id = p_community_id and user_id = p_user_id;
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id)
  values (p_community_id, auth.uid(), 'unmute_member', p_user_id);
end $$;

create or replace function public.community_ban_member(p_community_id uuid, p_user_id uuid, p_reason text default '', p_days int default null)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_actor text := public.community_role(p_community_id);
  v_member public.community_members;
begin
  if v_actor not in ('admin', 'staff', 'moderator') then
    raise exception 'Only moderators can ban members' using errcode = '42501';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 3650) then
    raise exception 'Ban duration must be between 1 day and 10 years' using errcode = '22023';
  end if;
  if v_actor = 'moderator' and (p_days is null or p_days > 30) then
    raise exception 'Moderators can ban for at most 30 days' using errcode = '22023';
  end if;
  select * into v_member from public.community_members where community_id = p_community_id and user_id = p_user_id;
  if v_member.role = 'moderator' and v_actor <> 'admin' and v_actor <> 'staff' then
    raise exception 'Only staff can ban a moderator' using errcode = '42501';
  end if;

  insert into public.community_bans (community_id, user_id, reason, banned_by, expires_at)
  values (p_community_id, p_user_id, left(coalesce(p_reason, ''), 500), auth.uid(),
          case when p_days is null then null else now() + make_interval(days => p_days) end)
  on conflict (community_id, user_id) do update
     set reason = excluded.reason, banned_by = excluded.banned_by, banned_at = now(), expires_at = excluded.expires_at;

  -- Banned users are excluded from reads, notifications and unread summaries by
  -- the community_is_banned() checks, so their rows are left untouched.
  update public.community_members set role = 'member' where community_id = p_community_id and user_id = p_user_id and role = 'moderator';
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id, reason)
  values (p_community_id, auth.uid(), 'ban_member', p_user_id, left(coalesce(p_reason, ''), 300));
end $$;

create or replace function public.community_unban_member(p_community_id uuid, p_user_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not public.community_can_moderate(p_community_id) then
    raise exception 'Only moderators can unmute members' using errcode = '42501';
  end if;
  delete from public.community_bans where community_id = p_community_id and user_id = p_user_id;
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id)
  values (p_community_id, auth.uid(), 'unban_member', p_user_id);
end $$;

create or replace function public.community_decide_report(p_report_id uuid, p_resolve boolean, p_note text default '')
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_report public.community_reports;
begin
  select * into v_report from public.community_reports where id = p_report_id;
  if not found then raise exception 'Report not found' using errcode = 'P0002'; end if;
  if not public.community_can_moderate(v_report.community_id) then
    raise exception 'Only moderators can resolve reports' using errcode = '42501';
  end if;
  update public.community_reports
     set status = case when p_resolve then 'resolved' else 'dismissed' end,
         resolved_by = auth.uid(), resolved_at = now(), resolution_note = left(coalesce(p_note, ''), 500)
   where id = p_report_id;
  insert into public.community_mod_actions (community_id, actor_id, action, target_message_id, reason)
  values (v_report.community_id, auth.uid(), case when p_resolve then 'resolve_report' else 'dismiss_report' end,
          v_report.message_id, left(coalesce(p_note, ''), 300));
end $$;

create or replace function public.community_set_channel_lock(p_channel_id uuid, p_locked boolean)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_channel public.community_channels;
begin
  select * into v_channel from public.community_channels where id = p_channel_id;
  if not found then raise exception 'Channel not found' using errcode = 'P0002'; end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can lock channels' using errcode = '42501';
  end if;
  update public.community_channels set is_locked = p_locked where id = p_channel_id;
  insert into public.community_mod_actions (community_id, actor_id, action, target_message_id)
  values (v_channel.community_id, auth.uid(), case when p_locked then 'lock_channel' else 'unlock_channel' end, null);
end $$;

-- Hard delete (staff only); used for illegal content that must not remain stored.
create or replace function public.community_purge_message(p_message_id bigint, p_reason text default '')
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_msg public.community_messages;
begin
  select * into v_msg from public.community_messages where id = p_message_id;
  if not found then raise exception 'Message not found' using errcode = 'P0002'; end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can purge messages' using errcode = '42501';
  end if;
  insert into public.community_mod_actions (community_id, actor_id, action, target_user_id, target_message_id, reason)
  values (v_msg.community_id, auth.uid(), 'purge_message', v_msg.author_id, p_message_id, left(coalesce(p_reason, ''), 300));
  delete from public.community_messages where id = p_message_id;
end $$;

-- ---------------------------------------------------------------------------
-- 10. Live audio sessions
-- ---------------------------------------------------------------------------

create or replace function public.community_live_list(p_community_id uuid, p_include_ended boolean default true)
returns table (
  id uuid, title text, description text, host_id uuid, host_name text, starts_at timestamptz, scheduled_minutes int,
  status text, listener_cap int, recording_status text, recording_url text, recording_duration_seconds int,
  total_attendees int, peak_listeners int, ended_at timestamptz, live_started_at timestamptz, chat_channel_id uuid
)
language sql stable security invoker set search_path = public as $$
  select s.id, s.title, s.description, s.host_id, s.host_name, s.starts_at, s.scheduled_minutes,
         s.status, s.listener_cap, s.recording_status, s.recording_url, s.recording_duration_seconds,
         s.total_attendees, s.peak_listeners, s.ended_at, s.live_started_at, s.chat_channel_id
  from public.community_live_sessions s
  where s.community_id = p_community_id
    and public.community_can_read(p_community_id)
    and (p_include_ended or s.status in ('scheduled', 'live'))
    and (s.status <> 'ended' or s.ended_at > now() - interval '30 days')
  order by case s.status when 'live' then 0 when 'scheduled' then 1 else 2 end, s.starts_at desc
  limit 50
$$;

-- Called by the client every ~60s while in the room. Accumulates listened time,
-- marks the user as present and keeps the session's peak listener count fresh.
-- Session counters are maintained by triggers (table owner) so that a
-- listener's heartbeat never needs UPDATE rights on the session row.
create or replace function public.community_live_attendance_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_session uuid := coalesce(new.session_id, old.session_id);
  v_active int;
begin
  select count(*) into v_active from public.community_live_attendance
   where session_id = v_session and last_seen_at > now() - interval '2 minutes';
  update public.community_live_sessions
     set peak_listeners = greatest(peak_listeners, v_active),
         total_attendees = case when TG_OP = 'INSERT' then total_attendees + 1 else total_attendees end
   where id = v_session;
  return coalesce(new, old);
end $$;

drop trigger if exists community_live_attendance_after_trg on public.community_live_attendance;
create trigger community_live_attendance_after_trg
  after insert or update of last_seen_at on public.community_live_attendance
  for each row execute function public.community_live_attendance_after_write();

-- Number of listeners seen in the last two minutes. SECURITY DEFINER because
-- attendance rows belong to other users; the count itself is public room state.
create or replace function public.community_live_active_count(p_session_id uuid, p_listeners_only boolean default false)
returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.community_live_attendance a
  where a.session_id = p_session_id and a.last_seen_at > now() - interval '2 minutes'
    and (not p_listeners_only or not exists (
      select 1 from public.profiles pr where pr.id = a.user_id and pr.role in ('admin', 'tutor')))
$$;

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

  insert into public.community_channel_reads (channel_id, user_id, last_read_message_id)
  values (v_session.chat_channel_id, auth.uid(),
          coalesce((select max(id) from public.community_messages where channel_id = v_session.chat_channel_id), 0))
  on conflict (channel_id, user_id) do nothing;

  return jsonb_build_object('ok', true, 'active', v_active, 'peak', greatest(v_session.peak_listeners, v_active));
end $$;

create or replace function public.community_live_leave(p_session_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  update public.community_live_attendance
     set left_at = now(),
         last_seen_at = now()
   where session_id = p_session_id and user_id = auth.uid();
end $$;

create or replace function public.community_live_raise_hand(p_session_id uuid, p_raised boolean)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_session public.community_live_sessions;
  v_hand public.community_live_hands;
begin
  select * into v_session from public.community_live_sessions
   where id = p_session_id and status = 'live';
  if not found then raise exception 'This session is not live' using errcode = '42501'; end if;
  if not public.community_can_read(v_session.community_id) then
    raise exception 'You are not a member of this community' using errcode = '42501';
  end if;
  if public.community_is_staff() then
    raise exception 'Hosts already have speaking rights' using errcode = '42501';
  end if;
  -- You must be in the room (seen in the last two minutes) to raise a hand.
  if not exists (select 1 from public.community_live_attendance a
                  where a.session_id = p_session_id and a.user_id = auth.uid()
                    and a.last_seen_at > now() - interval '2 minutes') then
    raise exception 'Join the live room before raising your hand' using errcode = '42501';
  end if;

  select * into v_hand from public.community_live_hands where session_id = p_session_id and user_id = auth.uid();
  if p_raised then
    if found and v_hand.status = 'waiting' then
      raise exception 'Your hand is already raised' using errcode = 'SB003';
    end if;
    insert into public.community_live_hands (session_id, user_id, status, raised_at)
    values (p_session_id, auth.uid(), 'waiting', now())
    on conflict (session_id, user_id) do update
       set status = 'waiting', raised_at = now(), decided_at = null, decided_by = null;
  else
    update public.community_live_hands set status = 'withdrawn', decided_at = now()
     where session_id = p_session_id and user_id = auth.uid() and status = 'waiting';
  end if;
  return jsonb_build_object('raised', p_raised);
end $$;

-- Host / staff: approve or reject a raised hand. Approval also flips the
-- LiveKit publish permission (done by the API route with the server SDK).
create or replace function public.community_live_decide_hand(p_session_id uuid, p_user_id uuid, p_approve boolean)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_session public.community_live_sessions;
  v_hand public.community_live_hands;
  v_speakers int;
begin
  select * into v_session from public.community_live_sessions where id = p_session_id and status = 'live';
  if not found then raise exception 'This session is not live' using errcode = '42501'; end if;
  if not public.community_can_moderate(v_session.community_id) then
    raise exception 'Only hosts can approve speakers' using errcode = '42501';
  end if;
  select * into v_hand from public.community_live_hands where session_id = p_session_id and user_id = p_user_id;
  if not found or v_hand.status <> 'waiting' then
    raise exception 'This hand is no longer raised' using errcode = 'P0002';
  end if;
  if p_approve then
    select count(*) into v_speakers from public.community_live_hands where session_id = p_session_id and status = 'approved';
    if v_speakers >= v_session.max_speakers then
      raise exception 'The speaker limit for this session has been reached' using errcode = '22023';
    end if;
    update public.community_live_hands set status = 'approved', decided_at = now(), decided_by = auth.uid()
     where session_id = p_session_id and user_id = p_user_id;
    update public.community_live_attendance set was_speaker = true where session_id = p_session_id and user_id = p_user_id;
  else
    update public.community_live_hands set status = 'rejected', decided_at = now(), decided_by = auth.uid()
     where session_id = p_session_id and user_id = p_user_id;
  end if;
  return jsonb_build_object('user_id', p_user_id, 'status', case when p_approve then 'approved' else 'rejected' end);
end $$;

-- Host ends a student's speaking turn (revokes publish permission via API route).
create or replace function public.community_live_revoke_speaker(p_session_id uuid, p_user_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_session public.community_live_sessions;
begin
  select * into v_session from public.community_live_sessions where id = p_session_id;
  if not found or not public.community_can_moderate(v_session.community_id) then
    raise exception 'Only hosts can manage speakers' using errcode = '42501';
  end if;
  update public.community_live_hands set status = 'withdrawn', decided_at = now(), decided_by = auth.uid()
   where session_id = p_session_id and user_id = p_user_id and status = 'approved';
end $$;

create or replace function public.community_live_hands_list(p_session_id uuid, p_status text default 'waiting')
returns table (user_id uuid, user_name text, status text, raised_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select h.user_id, h.user_name, h.status, h.raised_at
  from public.community_live_hands h
  join public.community_live_sessions s on s.id = h.session_id
  where h.session_id = p_session_id and h.status = coalesce(p_status, 'waiting')
    and public.community_can_moderate(s.community_id)
  order by h.raised_at
  limit 100
$$;

create or replace function public.community_live_set_status(p_session_id uuid, p_status text)
returns public.community_live_sessions
language plpgsql security invoker set search_path = public as $$
declare
  v_session public.community_live_sessions;
begin
  select * into v_session from public.community_live_sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can manage live sessions' using errcode = '42501';
  end if;
  if p_status = 'live' and v_session.status not in ('scheduled', 'live') then
    raise exception 'Only scheduled sessions can go live' using errcode = '22023';
  end if;
  if p_status = 'ended' and v_session.status <> 'live' then
    raise exception 'Only a live session can be ended' using errcode = '22023';
  end if;
  if p_status = 'cancelled' and v_session.status <> 'scheduled' then
    raise exception 'Only scheduled sessions can be cancelled' using errcode = '22023';
  end if;

  update public.community_live_sessions set
    status = p_status,
    live_started_at = case when p_status = 'live' then coalesce(live_started_at, now()) else live_started_at end,
    ended_at = case when p_status = 'ended' then now() else ended_at end
  where id = p_session_id
  returning * into v_session;

  if p_status = 'ended' then
    update public.community_live_attendance set left_at = coalesce(left_at, now())
     where session_id = p_session_id and left_at is null;
    update public.community_live_hands set status = 'withdrawn', decided_at = now()
     where session_id = p_session_id and status in ('waiting', 'approved');
  end if;
  return v_session;
end $$;

create or replace function public.community_live_set_recording(p_session_id uuid, p_status text, p_egress_id text default null)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_session public.community_live_sessions;
begin
  select * into v_session from public.community_live_sessions where id = p_session_id;
  if not found or not public.community_is_staff() then
    raise exception 'Only tutors and administrators can manage recordings' using errcode = '42501';
  end if;
  update public.community_live_sessions set
    recording_status = p_status,
    egress_id = coalesce(p_egress_id, egress_id),
    recording_started_at = case when p_status = 'recording' then coalesce(recording_started_at, now()) else recording_started_at end
  where id = p_session_id;
end $$;

create or replace function public.community_live_attendance_list(p_session_id uuid, p_offset int default 0, p_limit int default 100)
returns table (user_id uuid, user_name text, joined_at timestamptz, left_at timestamptz, seconds_listened int, was_speaker boolean)
language sql stable security invoker set search_path = public as $$
  -- user_name is a snapshot written when the row is created (other members'
  -- profiles are not readable under RLS).
  select a.user_id, nullif(a.user_name, ''), a.joined_at, a.left_at, a.seconds_listened, a.was_speaker
  from public.community_live_attendance a
  join public.community_live_sessions s on s.id = a.session_id
  where a.session_id = p_session_id and public.community_can_moderate(s.community_id)
  order by a.seconds_listened desc, a.joined_at
  offset least(greatest(coalesce(p_offset, 0), 0), 5000)
  limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

-- ---------------------------------------------------------------------------
-- 11. Notification fan-out jobs (service role only)
-- ---------------------------------------------------------------------------
create or replace function public.community_notification_job_create(
  p_kind text, p_community_id uuid, p_payload jsonb,
  p_message_id bigint default null, p_session_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_total int;
  v_filter text := coalesce(p_payload->>'notify_filter', 'all');
begin
  select count(*) into v_total from public.community_members m
   where m.community_id = p_community_id and m.status = 'active'
     and (v_filter <> 'live' or m.notify_live)
     and (v_filter <> 'all_level' or m.notify_level = 'all');
  insert into public.community_notification_jobs (kind, community_id, message_id, session_id, payload, total_count)
  values (p_kind, p_community_id, p_message_id, p_session_id, p_payload, v_total)
  returning id into v_id;
  return v_id;
end $$;

-- Process one job in chunks. Idempotent: dedupe key prevents duplicate rows.
create or replace function public.community_notification_job_process(p_job_id uuid, p_batch int default 500)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_job public.community_notification_jobs;
  v_filter text;
  v_offset int;
  v_inserted int := 0;
  v_dedupe text;
  v_type text;
  v_title text;
  v_body text;
  v_url text;
  v_meta jsonb;
  v_done boolean := false;
begin
  select * into v_job from public.community_notification_jobs where id = p_job_id for update;
  if not found then raise exception 'Job not found' using errcode = 'P0002'; end if;
  if v_job.status in ('done', 'failed') then
    return jsonb_build_object('status', v_job.status, 'processed', v_job.processed_count);
  end if;

  update public.community_notification_jobs set status = 'running' where id = p_job_id;
  v_filter := coalesce(v_job.payload->>'notify_filter', 'all');
  v_dedupe := v_job.payload->>'dedupe_key';
  v_type := coalesce(v_job.payload->>'type', 'COMMUNITY_ANNOUNCEMENT');
  v_title := left(v_job.payload->>'title', 120);
  v_body := left(v_job.payload->>'body', 300);
  v_url := v_job.payload->>'action_url';
  v_meta := coalesce(v_job.payload->'metadata', '{}'::jsonb) || jsonb_build_object('dedupe_key', v_dedupe);

  for v_offset in 0..ceil(v_job.total_count::numeric / greatest(p_batch, 1)) loop
    with batch as (
      insert into public.student_notifications (user_id, type, title, body, action_url, metadata)
      select m.user_id, v_type, v_title, v_body, v_url, v_meta
      from public.community_members m
      where m.community_id = v_job.community_id and m.status = 'active'
        and (v_filter <> 'live' or m.notify_live)
        and (v_filter <> 'all_level' or m.notify_level = 'all')
        and not exists (
          select 1 from public.student_notifications n
           where n.user_id = m.user_id and n.type = v_type and n.metadata->>'dedupe_key' = v_dedupe
        )
      limit greatest(p_batch, 1)
      returning 1
    )
    select count(*) into v_inserted from batch;

    update public.community_notification_jobs
       set processed_count = processed_count + v_inserted, updated_at = now()
     where id = p_job_id;

    exit when v_inserted = 0;
  end loop;

  update public.community_notification_jobs set status = 'done', updated_at = now() where id = p_job_id;
  return jsonb_build_object('status', 'done', 'processed', (select processed_count from public.community_notification_jobs where id = p_job_id));
end $$;

-- Service-role-only functions
revoke execute on function public.community_notification_job_create(text, uuid, jsonb, bigint, uuid) from public, anon, authenticated;
revoke execute on function public.community_notification_job_process(uuid, int) from public, anon, authenticated;
revoke execute on function public.community_backfill_default_memberships(int) from public, anon, authenticated;
revoke execute on function public.community_is_admin() from anon;
revoke execute on function public.community_is_staff() from anon;
revoke execute on function public.community_is_banned(uuid) from anon;
revoke execute on function public.community_is_muted(uuid) from anon;
revoke execute on function public.community_role(uuid) from anon;
revoke execute on function public.community_can_read(uuid) from anon;
revoke execute on function public.community_can_moderate(uuid) from anon;

-- ---------------------------------------------------------------------------
-- 12. Seed the initial communities
-- ---------------------------------------------------------------------------
insert into public.communities (slug, name, description, emoji, kind, join_policy, auto_join_new_students) values
  ('general', 'General Community', 'Welcome to the SBA family. Introduce yourself, ask anything and meet other champions.', '🏆', 'general', 'open', true),
  ('mathematics', 'Mathematics', 'Calculations, worked examples, exam tricks and practice questions.', '➗', 'subject', 'open', false),
  ('english', 'English', 'Comprehension, grammar, lexis and structure, and essay writing.', '📖', 'subject', 'open', false),
  ('physics', 'Physics', 'Mechanics, waves, electricity and worked calculations.', '⚛️', 'subject', 'open', false),
  ('chemistry', 'Chemistry', 'Structures, reactions, equations and periodic table questions.', '🧪', 'subject', 'open', false),
  ('biology', 'Biology', 'Cells, genetics, ecology and diagrams explained simply.', '🧬', 'subject', 'open', false)
on conflict (slug) do nothing;

insert into public.community_channels (community_id, slug, name, description, kind, position)
select c.id, v.slug, v.name, v.description, v.kind, v.position
from public.communities c
join (values
  ('general', 'announcements', 'Announcements', 'Official SBA announcements. Only tutors and admins can post.', 'announcements', 0),
  ('general', 'general', 'General', 'Talk about anything school, exams or life.', 'text', 1),
  ('general', 'introductions', 'Introductions', 'Say hello and tell us who you are.', 'text', 2),
  ('general', 'help-desk', 'Help Desk', 'Ask for help using the platform and get support.', 'text', 3),
  ('general', 'live', 'Live Sessions', 'Chat during live audio lessons.', 'live', 4),
  ('mathematics', 'announcements', 'Announcements', 'Maths announcements from tutors.', 'announcements', 0),
  ('mathematics', 'general', 'General', 'General maths discussion.', 'text', 1),
  ('mathematics', 'questions', 'Questions', 'Ask maths questions and get explanations.', 'text', 2),
  ('mathematics', 'materials', 'Materials', 'Share notes, PDFs and worked examples.', 'text', 3),
  ('mathematics', 'live', 'Live Sessions', 'Chat during live maths lessons.', 'live', 4),
  ('english', 'announcements', 'Announcements', 'English announcements from tutors.', 'announcements', 0),
  ('english', 'general', 'General', 'General English discussion.', 'text', 1),
  ('english', 'questions', 'Questions', 'Ask English questions and get explanations.', 'text', 2),
  ('english', 'materials', 'Materials', 'Share notes and PDFs and essay samples.', 'text', 3),
  ('english', 'live', 'Live Sessions', 'Chat during live English lessons.', 'live', 4),
  ('physics', 'announcements', 'Announcements', 'Physics announcements from tutors.', 'announcements', 0),
  ('physics', 'general', 'General', 'General physics discussion.', 'text', 1),
  ('physics', 'questions', 'Questions', 'Ask physics questions and get explanations.', 'text', 2),
  ('physics', 'materials', 'Materials', 'Share notes, formula sheets and worked examples.', 'text', 3),
  ('physics', 'live', 'Live Sessions', 'Chat during live physics lessons.', 'live', 4),
  ('chemistry', 'announcements', 'Announcements', 'Chemistry announcements from tutors.', 'announcements', 0),
  ('chemistry', 'general', 'General', 'General chemistry discussion.', 'text', 1),
  ('chemistry', 'questions', 'Questions', 'Ask chemistry questions and get explanations.', 'text', 2),
  ('chemistry', 'materials', 'Materials', 'Share notes, equations and worked examples.', 'text', 3),
  ('chemistry', 'live', 'Live Sessions', 'Chat during live chemistry lessons.', 'live', 4),
  ('biology', 'announcements', 'Announcements', 'Biology announcements from tutors.', 'announcements', 0),
  ('biology', 'general', 'General', 'General biology discussion.', 'text', 1),
  ('biology', 'questions', 'Questions', 'Ask biology questions and get explanations.', 'text', 2),
  ('biology', 'materials', 'Materials', 'Share notes, diagrams and summaries.', 'text', 3),
  ('biology', 'live', 'Live Sessions', 'Chat during live biology lessons.', 'live', 4)
) as v(community_slug, slug, name, description, kind, position) on v.community_slug = c.slug
where not exists (
  select 1 from public.community_channels ch where ch.community_id = c.id and ch.slug = v.slug
);

-- Run last so it covers every community function defined above.
do $$
  declare f record;
begin
  -- Anon and PUBLIC never need any community function (Postgres grants
  -- EXECUTE to PUBLIC by default; `authenticated` keeps its default grant).
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'community_%'
  loop
    execute format('revoke execute on function public.%s from public, anon', f.oid::regprocedure);
  end loop;
end $$;
