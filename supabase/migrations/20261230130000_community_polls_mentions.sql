-- =============================================================================
-- SBA Community: polls & voting, @everyone and group mentions
-- =============================================================================
-- Additive only; requires 20261230120000_community.sql. Safe to re-run.
--
--  * Polls are created by tutors/admins inside a channel. A poll is carried by
--    an ordinary message (so it appears in the timeline, unread counts, pins
--    and history like anything else) and has its own row for the ballot data.
--  * One ballot per member per poll (primary key) prevents duplicate votes.
--    Option counts are maintained incrementally by a trigger, so showing
--    results never aggregates the ballots of a large community.
--  * Mention groups are small, staff-managed lists of community members
--    (e.g. "SS2 Science"). @everyone and @group are mass mentions: only
--    tutors/admins can use them, and their notifications go through the
--    existing chunked job queue instead of being written inline.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Mention groups
-- ---------------------------------------------------------------------------
create table if not exists public.community_mention_groups (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 1 and 48),
  name text not null check (char_length(name) between 2 and 40),
  description text not null default '' check (char_length(description) <= 200),
  join_policy text not null default 'open' check (join_policy in ('open', 'approval')),
  member_count int not null default 0 check (member_count >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (community_id, slug)
);
create unique index if not exists community_mention_groups_name_idx
  on public.community_mention_groups (community_id, lower(name));

create table if not exists public.community_mention_group_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  group_id uuid not null references public.community_mention_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'pending')),
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists community_mention_group_members_user_idx
  on public.community_mention_group_members (user_id, status) where status = 'active';

-- ---------------------------------------------------------------------------
-- 2. Polls
-- ---------------------------------------------------------------------------
create table if not exists public.community_polls (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  channel_id uuid not null references public.community_channels(id) on delete cascade,
  message_id bigint not null unique references public.community_messages(id) on delete cascade,
  question text not null check (char_length(question) between 3 and 300),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 10),
  max_choices int not null default 1 check (max_choices between 1 and 10),
  results_visibility text not null default 'after_vote' check (results_visibility in ('after_vote', 'always', 'when_closed')),
  status text not null default 'open' check (status in ('open', 'closed')),
  closes_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  total_votes int not null default 0 check (total_votes >= 0),
  vote_counts jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists community_polls_channel_idx
  on public.community_polls (channel_id, created_at desc);

-- One row per member per poll. option_ids are indexes into community_polls.options.
create table if not exists public.community_poll_votes (
  community_id uuid not null references public.communities(id) on delete cascade,
  poll_id uuid not null references public.community_polls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_ids smallint[] not null check (cardinality(option_ids) between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
create index if not exists community_poll_votes_poll_idx
  on public.community_poll_votes (poll_id);

-- ---------------------------------------------------------------------------
-- 3. Messages: mass mentions + mention name snapshots
-- ---------------------------------------------------------------------------
alter table public.community_messages
  add column if not exists mention_all boolean not null default false,
  add column if not exists mention_group_ids uuid[] not null default '{}';
-- Names are snapshotted because other members' profiles are not readable under RLS.
alter table public.community_mentions
  add column if not exists user_name text not null default '';

alter table public.community_notification_jobs drop constraint if exists community_notification_jobs_kind_check;
alter table public.community_notification_jobs
  add constraint community_notification_jobs_kind_check
  check (kind in ('announcement', 'live_reminder', 'mention'));

-- ---------------------------------------------------------------------------
-- 4. Row level security
-- ---------------------------------------------------------------------------
alter table public.community_mention_groups enable row level security;
alter table public.community_mention_group_members enable row level security;
alter table public.community_polls enable row level security;
alter table public.community_poll_votes enable row level security;

drop policy if exists "community_mention_groups_read" on public.community_mention_groups;
create policy "community_mention_groups_read" on public.community_mention_groups
  for select to authenticated
  using (public.community_can_read(community_id));

drop policy if exists "community_mention_groups_staff_write" on public.community_mention_groups;
create policy "community_mention_groups_staff_write" on public.community_mention_groups
  for all to authenticated
  using (public.community_is_staff())
  with check (public.community_is_staff());

drop policy if exists "community_mention_group_members_read" on public.community_mention_group_members;
create policy "community_mention_group_members_read" on public.community_mention_group_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.community_is_staff()
    or public.community_role(community_id) = 'moderator'
  );

-- Members join open groups themselves; the trigger below enforces the rest.
drop policy if exists "community_mention_group_members_insert" on public.community_mention_group_members;
create policy "community_mention_group_members_insert" on public.community_mention_group_members
  for insert to authenticated
  with check (
    public.community_can_read(community_id)
    and (user_id = auth.uid() or public.community_is_staff())
  );

drop policy if exists "community_mention_group_members_leave" on public.community_mention_group_members;
create policy "community_mention_group_members_leave" on public.community_mention_group_members
  for delete to authenticated
  using (user_id = auth.uid() or public.community_is_staff());

drop policy if exists "community_mention_group_members_staff_update" on public.community_mention_group_members;
create policy "community_mention_group_members_staff_update" on public.community_mention_group_members
  for update to authenticated
  using (public.community_is_staff())
  with check (public.community_is_staff());

drop policy if exists "community_polls_read" on public.community_polls;
create policy "community_polls_read" on public.community_polls
  for select to authenticated
  using (public.community_can_read(community_id));

drop policy if exists "community_polls_staff_write" on public.community_polls;
create policy "community_polls_staff_write" on public.community_polls
  for all to authenticated
  using (public.community_is_staff())
  with check (public.community_is_staff());

-- Ballots are private: a member only ever reads their own.
drop policy if exists "community_poll_votes_self_read" on public.community_poll_votes;
create policy "community_poll_votes_self_read" on public.community_poll_votes
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "community_poll_votes_self_insert" on public.community_poll_votes;
create policy "community_poll_votes_self_insert" on public.community_poll_votes
  for insert to authenticated
  with check (user_id = auth.uid() and public.community_can_read(community_id));

drop policy if exists "community_poll_votes_self_update" on public.community_poll_votes;
create policy "community_poll_votes_self_update" on public.community_poll_votes
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "community_poll_votes_self_delete" on public.community_poll_votes;
create policy "community_poll_votes_self_delete" on public.community_poll_votes
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.community_mention_groups from anon;
revoke all on public.community_mention_group_members from anon;
revoke all on public.community_polls from anon;
revoke all on public.community_poll_votes from anon;

-- ---------------------------------------------------------------------------
-- 5. Triggers
-- ---------------------------------------------------------------------------

-- Fill community_id, enforce join policy and active membership, keep member_count.
create or replace function public.community_mention_group_members_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_group public.community_mention_groups;
begin
  select * into v_group from public.community_mention_groups where id = new.group_id;
  if not found then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;
  new.community_id := v_group.community_id;

  if TG_OP = 'UPDATE' then
    if old.group_id <> new.group_id or old.user_id <> new.user_id then
      raise exception 'Group membership identity cannot be changed' using errcode = '42501';
    end if;
    if old.status is distinct from new.status and not public.community_is_staff() then
      raise exception 'Only tutors and administrators can approve group members' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Target must be an active member of the community.
  if not exists (
    select 1 from public.community_members m
    where m.community_id = v_group.community_id and m.user_id = new.user_id and m.status = 'active'
  ) then
    raise exception 'Only active members of the community can join a group' using errcode = '42501';
  end if;
  if new.user_id = auth.uid() then
    -- Self-join: open groups join immediately, approval groups create a request.
    if v_group.join_policy = 'open' then new.status := 'active'; else new.status := 'pending'; end if;
    new.added_by := auth.uid();
  elsif not public.community_is_staff() then
    raise exception 'Only tutors and administrators can add members to a group' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists community_mention_group_members_before_trg on public.community_mention_group_members;
create trigger community_mention_group_members_before_trg
  before insert or update on public.community_mention_group_members
  for each row execute function public.community_mention_group_members_before();

create or replace function public.community_mention_group_members_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_delta int := 0;
begin
  if TG_OP = 'INSERT' and new.status = 'active' then v_delta := 1;
  elsif TG_OP = 'DELETE' and old.status = 'active' then v_delta := -1;
  elsif TG_OP = 'UPDATE' then
    if old.status = 'pending' and new.status = 'active' then v_delta := 1;
    elsif old.status = 'active' and new.status = 'pending' then v_delta := -1;
    end if;
  end if;
  if v_delta <> 0 then
    update public.community_mention_groups
       set member_count = greatest(member_count + v_delta, 0)
     where id = coalesce(new.group_id, old.group_id);
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists community_mention_group_members_after_trg on public.community_mention_group_members;
create trigger community_mention_group_members_after_trg
  after insert or update of status or delete on public.community_mention_group_members
  for each row execute function public.community_mention_group_members_after();

-- Poll settings are fixed at creation; only staff close/reopen; counts are system-maintained.
create or replace function public.community_polls_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if TG_OP = 'DELETE' then return old; end if;
  if TG_OP = 'UPDATE' then
    if old.id <> new.id or old.community_id <> new.community_id or old.channel_id <> new.channel_id
       or old.message_id <> new.message_id or old.question <> new.question or old.options <> new.options
       or old.max_choices <> new.max_choices or old.results_visibility <> new.results_visibility
       or old.created_by <> new.created_by then
      raise exception 'Poll questions and options cannot be changed after posting' using errcode = '42501';
    end if;
    if (old.status is distinct from new.status or old.closes_at is distinct from new.closes_at
        or old.closed_at is distinct from new.closed_at or old.closed_by is distinct from new.closed_by)
       and not public.community_is_staff() then
      raise exception 'Only tutors and administrators can close or reopen polls' using errcode = '42501';
    end if;
    if (old.vote_counts is distinct from new.vote_counts or old.total_votes is distinct from new.total_votes)
       and current_setting('sba.community_system', true) is distinct from 'on' then
      raise exception 'Vote counts are maintained by the system' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists community_polls_guard_trg on public.community_polls;
create trigger community_polls_guard_trg
  before update or delete on public.community_polls
  for each row execute function public.community_polls_guard();

-- Ballots: identity is fixed, the poll must be open, banned members cannot vote.
create or replace function public.community_poll_votes_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_poll public.community_polls;
begin
  if TG_OP = 'UPDATE' and (old.poll_id <> new.poll_id or old.user_id <> new.user_id) then
    raise exception 'Vote identity cannot be changed' using errcode = '42501';
  end if;
  select * into v_poll from public.community_polls where id = new.poll_id;
  if not found then
    raise exception 'Poll not found' using errcode = 'P0002';
  end if;
  new.community_id := v_poll.community_id;
  if v_poll.status <> 'open' or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'This poll is closed' using errcode = 'SB007';
  end if;
  if exists (
    select 1 from public.community_bans b
    where b.community_id = v_poll.community_id and b.user_id = new.user_id
      and (b.expires_at is null or b.expires_at > now())
  ) then
    raise exception 'You are banned from this community' using errcode = '42501';
  end if;
  if TG_OP = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

drop trigger if exists community_poll_votes_guard_trg on public.community_poll_votes;
create trigger community_poll_votes_guard_trg
  before insert or update on public.community_poll_votes
  for each row execute function public.community_poll_votes_guard();

-- Maintain option counts incrementally (table owner): O(options touched), not O(ballots).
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
  update public.community_polls p
     set vote_counts = coalesce((
           select jsonb_object_agg(d.k, greatest(coalesce((p.vote_counts ->> d.k)::int, 0) + d.delta, 0))
           from (
             select x.o::text as k, sum(x.s) as delta
             from (
               select unnest(v_new) as o, 1 as s
               union all
               select unnest(v_old) as o, -1 as s
             ) x
             group by x.o
           ) d), p.vote_counts),
         total_votes = greatest(total_votes + case when TG_OP = 'INSERT' then 1 when TG_OP = 'DELETE' then -1 else 0 end, 0)
   where p.id = v_poll;
  return coalesce(new, old);
end $$;

drop trigger if exists community_poll_votes_after_trg on public.community_poll_votes;
create trigger community_poll_votes_after_trg
  after insert or update of option_ids or delete on public.community_poll_votes
  for each row execute function public.community_poll_votes_after();

-- Mentions are fixed when a message is posted (authors may still edit the text).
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
  if old.mention_all is distinct from new.mention_all
     or old.mention_group_ids is distinct from new.mention_group_ids then
    raise exception 'Mentions cannot be changed after posting' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- 6. Poll state (one shape used by the message view and the vote RPCs)
-- ---------------------------------------------------------------------------
create or replace function public.community_poll_results_visible(p_poll_id uuid)
returns boolean
language sql stable security invoker set search_path = public as $$
  select case
    when public.community_is_staff() then true
    when p.status = 'closed' or (p.closes_at is not null and p.closes_at <= now()) then true
    when p.results_visibility = 'always' then true
    when p.results_visibility = 'when_closed' then false
    else exists (select 1 from public.community_poll_votes v where v.poll_id = p.id and v.user_id = auth.uid())
  end
  from public.community_polls p
  where p.id = p_poll_id;
$$;

create or replace function public.community_poll_state(p_poll_id uuid)
returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'id', p.id,
    'message_id', p.message_id,
    'channel_id', p.channel_id,
    'question', p.question,
    'options', p.options,
    'max_choices', p.max_choices,
    'results_visibility', p.results_visibility,
    -- A poll whose closing time has passed is closed, whatever the stored status says.
    'status', case when p.status = 'open' and p.closes_at is not null and p.closes_at <= now() then 'closed' else p.status end,
    'closes_at', p.closes_at,
    'closed_at', p.closed_at,
    'total_votes', p.total_votes,
    'vote_counts', case when public.community_poll_results_visible(p.id) then p.vote_counts else null end,
    'my_choices', coalesce((select array_agg(x order by x) from unnest(v.option_ids) as x), '{}'::smallint[]),
    'has_voted', v.user_id is not null,
    'author_id', p.created_by,
    'can_manage', public.community_is_staff()
  )
  from public.community_polls p
  left join public.community_poll_votes v on v.poll_id = p.id and v.user_id = auth.uid()
  where p.id = p_poll_id and public.community_can_read(p.community_id);
$$;

-- ---------------------------------------------------------------------------
-- 7. Mention groups: functions
-- ---------------------------------------------------------------------------
create or replace function public.community_mention_group_list(p_community_id uuid)
returns table (id uuid, name text, slug text, description text, join_policy text, member_count int,
               joined_by_me boolean, my_status text, can_manage boolean)
language sql stable security invoker set search_path = public as $$
  select g.id, g.name, g.slug, g.description, g.join_policy, g.member_count,
         exists (select 1 from public.community_mention_group_members gm
                  where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'active'),
         coalesce((select gm.status from public.community_mention_group_members gm
                    where gm.group_id = g.id and gm.user_id = auth.uid()), ''),
         public.community_is_staff()
  from public.community_mention_groups g
  where g.community_id = p_community_id and public.community_can_read(p_community_id)
  order by lower(g.name), g.id
  limit 100
$$;

create or replace function public.community_mention_group_create(
  p_community_id uuid, p_name text, p_description text default '', p_join_policy text default 'open'
)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_base text;
  v_slug text;
  v_n int := 1;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can create groups' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'Group names must be between 2 and 40 characters' using errcode = '22023';
  end if;
  if char_length(coalesce(p_description, '')) > 200 then
    raise exception 'Group descriptions are limited to 200 characters' using errcode = '22023';
  end if;
  if coalesce(p_join_policy, 'open') not in ('open', 'approval') then
    raise exception 'Invalid join policy' using errcode = '22023';
  end if;
  if (select count(*) from public.community_mention_groups where community_id = p_community_id) >= 50 then
    raise exception 'A community can have at most 50 groups' using errcode = '22023';
  end if;

  v_base := left(trim(both '-' from coalesce(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '')), 40);
  if v_base = '' or v_base ~ '^[0-9]+$' then v_base := 'group-' || coalesce(nullif(v_base, ''), v_n); end if;
  v_slug := v_base;
  while exists (select 1 from public.community_mention_groups g where g.community_id = p_community_id and g.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := left(v_base, 43) || '-' || v_n;
  end loop;
  if exists (select 1 from public.community_mention_groups g where g.community_id = p_community_id and lower(g.name) = lower(v_name)) then
    raise exception 'A group with this name already exists' using errcode = '23505';
  end if;

  insert into public.community_mention_groups (community_id, slug, name, description, join_policy, created_by)
  values (p_community_id, v_slug, v_name, left(trim(coalesce(p_description, '')), 200), coalesce(p_join_policy, 'open'), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.community_mention_group_update(
  p_group_id uuid, p_name text, p_description text default '', p_join_policy text default null
)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_group public.community_mention_groups;
  v_name text := trim(coalesce(p_name, ''));
begin
  select * into v_group from public.community_mention_groups where id = p_group_id;
  if not found then raise exception 'Group not found' using errcode = 'P0002'; end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can change groups' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'Group names must be between 2 and 40 characters' using errcode = '22023';
  end if;
  if char_length(coalesce(p_description, '')) > 200 then
    raise exception 'Group descriptions are limited to 200 characters' using errcode = '22023';
  end if;
  if p_join_policy is not null and p_join_policy not in ('open', 'approval') then
    raise exception 'Invalid join policy' using errcode = '22023';
  end if;
  if exists (select 1 from public.community_mention_groups g
              where g.community_id = v_group.community_id and g.id <> p_group_id and lower(g.name) = lower(v_name)) then
    raise exception 'A group with this name already exists' using errcode = '23505';
  end if;
  update public.community_mention_groups
     set name = v_name,
         description = left(trim(coalesce(p_description, '')), 200),
         join_policy = coalesce(p_join_policy, join_policy)
   where id = p_group_id;
end $$;

create or replace function public.community_mention_group_delete(p_group_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.community_mention_groups where id = p_group_id) then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can delete groups' using errcode = '42501';
  end if;
  delete from public.community_mention_groups where id = p_group_id;
end $$;

create or replace function public.community_mention_group_join(p_group_id uuid)
returns text
language plpgsql security invoker set search_path = public as $$
declare
  v_status text;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  insert into public.community_mention_group_members (group_id, user_id, status, added_by)
  values (p_group_id, auth.uid(), 'pending', auth.uid())
  on conflict (group_id, user_id) do update set status = excluded.status, added_by = excluded.added_by
  returning status into v_status;
  return v_status;
end $$;

create or replace function public.community_mention_group_leave(p_group_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  delete from public.community_mention_group_members where group_id = p_group_id and user_id = auth.uid();
end $$;

-- Staff: add/approve (p_active) or remove a member.
create or replace function public.community_mention_group_set_member(p_group_id uuid, p_user_id uuid, p_active boolean)
returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can manage group members' using errcode = '42501';
  end if;
  if p_active then
    insert into public.community_mention_group_members (group_id, user_id, status, added_by)
    values (p_group_id, p_user_id, 'active', auth.uid())
    on conflict (group_id, user_id) do update set status = 'active', added_by = excluded.added_by;
  else
    delete from public.community_mention_group_members where group_id = p_group_id and user_id = p_user_id;
  end if;
end $$;

-- Members of a group (staff/moderators manage; the list also drives autocomplete).
create or replace function public.community_mention_group_member_list(p_group_id uuid, p_offset int default 0, p_limit int default 50)
returns table (user_id uuid, user_name text, status text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select gm.user_id, coalesce(nullif(pr.full_name, ''), 'Member'), gm.status, gm.created_at
  from public.community_mention_group_members gm
  join public.community_mention_groups g on g.id = gm.group_id
  left join public.profiles pr on pr.id = gm.user_id
  where gm.group_id = p_group_id and public.community_is_staff()
  order by case when gm.status = 'pending' then 0 else 1 end, lower(pr.full_name), gm.user_id
  offset least(greatest(coalesce(p_offset, 0), 0), 5000)
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

-- ---------------------------------------------------------------------------
-- 8. Messaging: names with mentions, mass mentions
-- ---------------------------------------------------------------------------
drop function if exists public.community_resolve_notify_targets(uuid, uuid, bigint, uuid, uuid[]);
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
            where f.message_id = p_root_message_id and f.user_id <> p_sender
              and not exists (select 1 from public.community_bans b where b.community_id = p_community_id
                               and b.user_id = f.user_id and (b.expires_at is null or b.expires_at > now()))
            limit 200
         ) f
       ), '{}'::uuid[])
  ) x
  where not exists (select 1 from public.community_bans b where b.community_id = p_community_id
                     and b.user_id = x and (b.expires_at is null or b.expires_at > now()));

  return query select v_mentions, v_names, v_notify;
end $$;

drop function if exists public.community_send_message(uuid, text, jsonb, bigint, uuid[], uuid);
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

-- Mention badge: direct mentions plus @everyone / group mentions of channels I read.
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
-- 9. Polls: functions
-- ---------------------------------------------------------------------------
create or replace function public.community_poll_create(
  p_channel_id uuid,
  p_question text,
  p_options text[],
  p_max_choices int default 1,
  p_results_visibility text default 'after_vote',
  p_closes_at timestamptz default null
)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_channel public.community_channels;
  v_question text := trim(coalesce(p_question, ''));
  v_options text[] := '{}';
  v_o text;
  v_max int := coalesce(p_max_choices, 1);
  v_sent jsonb;
  v_message_id bigint;
  v_poll_id uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.community_is_staff() then
    raise exception 'Only tutors and administrators can create polls' using errcode = '42501';
  end if;
  select * into v_channel from public.community_channels where id = p_channel_id;
  if not found then raise exception 'Channel not found' using errcode = 'P0002'; end if;
  if v_channel.is_archived or v_channel.is_locked then
    raise exception 'This channel is read-only' using errcode = '42501';
  end if;
  if v_channel.kind = 'live' then
    raise exception 'Polls are not available in live chat' using errcode = '22023';
  end if;

  if char_length(v_question) < 3 or char_length(v_question) > 300 then
    raise exception 'Poll questions must be between 3 and 300 characters' using errcode = '22023';
  end if;
  if p_options is null or cardinality(p_options) < 2 or cardinality(p_options) > 10 then
    raise exception 'A poll needs between 2 and 10 options' using errcode = '22023';
  end if;
  foreach v_o in array p_options loop
    v_o := trim(coalesce(v_o, ''));
    if char_length(v_o) < 1 or char_length(v_o) > 120 then
      raise exception 'Poll options must be between 1 and 120 characters' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(v_options) x where lower(x) = lower(v_o)) then
      raise exception 'Poll options must be different' using errcode = '22023';
    end if;
    v_options := v_options || v_o;
  end loop;
  if v_max < 1 or v_max > cardinality(v_options) then
    raise exception 'Invalid number of choices' using errcode = '22023';
  end if;
  if coalesce(p_results_visibility, 'after_vote') not in ('after_vote', 'always', 'when_closed') then
    raise exception 'Invalid results visibility' using errcode = '22023';
  end if;
  if p_closes_at is not null and (p_closes_at < now() + interval '5 minutes' or p_closes_at > now() + interval '90 days') then
    raise exception 'Polls can close between 5 minutes and 90 days from now' using errcode = '22023';
  end if;

  -- The poll rides on a normal message so the timeline, unread counts and
  -- history treat it like any other post.
  v_sent := public.community_send_message(p_channel_id, v_question, '[]'::jsonb, null, '{}'::uuid[], null, false, '{}'::uuid[]);
  v_message_id := (v_sent -> 'message' ->> 'id')::bigint;

  insert into public.community_polls
    (community_id, channel_id, message_id, question, options, max_choices, results_visibility, closes_at, created_by)
  values (v_channel.community_id, p_channel_id, v_message_id, v_question, to_jsonb(v_options), v_max,
          coalesce(p_results_visibility, 'after_vote'), p_closes_at, auth.uid())
  returning id into v_poll_id;

  return jsonb_build_object('poll', public.community_poll_state(v_poll_id), 'message_id', v_message_id);
end $$;

create or replace function public.community_poll_vote(p_poll_id uuid, p_option_ids smallint[])
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_poll public.community_polls;
  v_n int;
  v_o smallint;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_poll from public.community_polls where id = p_poll_id;
  if not found then raise exception 'Poll not found' using errcode = 'P0002'; end if;
  if not public.community_can_read(v_poll.community_id) then
    raise exception 'You are not a member of this community' using errcode = '42501';
  end if;
  if v_poll.status <> 'open' or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'This poll is closed' using errcode = 'SB007';
  end if;

  v_n := jsonb_array_length(v_poll.options);
  if p_option_ids is null or cardinality(p_option_ids) < 1 or cardinality(p_option_ids) > least(v_poll.max_choices, v_n) then
    raise exception using message = format('Choose between 1 and %s options', least(v_poll.max_choices, v_n)), errcode = '22023';
  end if;
  foreach v_o in array p_option_ids loop
    if v_o is null or v_o < 0 or v_o >= v_n then
      raise exception 'Invalid poll option' using errcode = '22023';
    end if;
  end loop;
  if (select count(distinct x) from unnest(p_option_ids) x) <> cardinality(p_option_ids) then
    raise exception 'Poll options must be different' using errcode = '22023';
  end if;

  -- One ballot per member: a second vote replaces the first instead of adding to it.
  insert into public.community_poll_votes (poll_id, user_id, option_ids)
  values (p_poll_id, auth.uid(), p_option_ids)
  on conflict (poll_id, user_id) do update
     set option_ids = excluded.option_ids, updated_at = now();

  return jsonb_build_object('poll', public.community_poll_state(p_poll_id));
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
         closed_at = case when p_status = 'closed' then now() else null end,
         closed_by = case when p_status = 'closed' then auth.uid() else null end
   where id = p_poll_id;

  return jsonb_build_object('poll', public.community_poll_state(p_poll_id));
end $$;

-- ---------------------------------------------------------------------------
-- 10. Message view: mention details and poll state (columns appended)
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
  (select public.community_poll_state(p.id) from public.community_polls p where p.message_id = m.id) as poll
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
-- 11. Notification jobs: mass mentions reuse the chunked queue
-- ---------------------------------------------------------------------------
-- Audience rule shared by job creation and processing.
--   all | live | all_level   (announcements, live reminders)
--   everyone                  (@everyone: members whose notification level is not "none")
--   group:<uuid>              (@group: active members of that group, same rule)
create or replace function public.community_notification_job_audience(m public.community_members, p_filter text)
returns boolean
language sql stable security definer set search_path = public as $$
  select case p_filter
    when 'live' then m.notify_live
    when 'all_level' then m.notify_level = 'all'
    when 'everyone' then m.notify_level <> 'none'
    else case when p_filter like 'group:%' then
           m.notify_level <> 'none' and exists (
             select 1 from public.community_mention_group_members gm
              where gm.group_id = substring(p_filter from 7)::uuid and gm.user_id = m.user_id and gm.status = 'active')
         else true
    end
  end;
$$;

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
     and public.community_notification_job_audience(m, v_filter);
  insert into public.community_notification_jobs (kind, community_id, message_id, session_id, payload, total_count)
  values (p_kind, p_community_id, p_message_id, p_session_id, p_payload, v_total)
  returning id into v_id;
  return v_id;
end $$;

drop function if exists public.community_notification_job_process(uuid, int);
-- p_max_batches caps the work done in one call (used when a request processes a
-- mention job inline); the rest is finished by the job runner or a cron.
create or replace function public.community_notification_job_process(p_job_id uuid, p_batch int default 500, p_max_batches int default null)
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
        and public.community_notification_job_audience(m, v_filter)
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

    exit when v_inserted = 0 or (p_max_batches is not null and v_offset >= greatest(p_max_batches, 1) - 1);
  end loop;

  update public.community_notification_jobs
     set status = case when v_inserted = 0 then 'done' else 'running' end, updated_at = now()
   where id = p_job_id;
  if v_inserted = 0 then
    update public.community_notification_jobs set status = 'done', updated_at = now() where id = p_job_id;
  end if;
  return jsonb_build_object('status', 'done', 'processed', (select processed_count from public.community_notification_jobs where id = p_job_id));
end $$;

-- Service-role-only functions (a replaced function gets fresh default grants,
-- so the restriction is restated here for the ones this migration redefines).
revoke execute on function public.community_notification_job_create(text, uuid, jsonb, bigint, uuid) from public, anon, authenticated;
revoke execute on function public.community_notification_job_process(uuid, int, int) from public, anon, authenticated;
revoke execute on function public.community_notification_job_audience(public.community_members, text) from public, anon, authenticated;

-- Run last so it covers every function defined above.
do $$
  declare f record;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'community_%'
  loop
    execute format('revoke execute on function public.%s from public, anon', f.oid::regprocedure);
  end loop;
end $$;
