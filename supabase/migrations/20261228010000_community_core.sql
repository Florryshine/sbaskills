-- SBA Community foundation. Additive migration; does not alter existing student/auth tables.
create table if not exists public.community_rooms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  room_type text not null default 'subject'
    check (room_type in ('general', 'subject', 'custom')),
  join_policy text not null default 'open'
    check (join_policy in ('open', 'invite_only', 'admin_only')),
  status text not null default 'active'
    check (status in ('active', 'archived', 'closed')),
  max_members integer not null default 50000
    check (max_members between 1 and 200000),
  allow_student_posts boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.community_memberships (
  room_id uuid not null references public.community_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_role text not null default 'student'
    check (member_role in ('student', 'teacher', 'moderator', 'admin')),
  membership_status text not null default 'active'
    check (membership_status in ('active', 'invited', 'left', 'removed')),
  joined_at timestamptz,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.community_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.community_rooms(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete restrict,
  body text not null default '' check (char_length(body) <= 10000),
  message_type text not null default 'text'
    check (message_type in ('text', 'announcement', 'system')),
  reply_to uuid references public.community_messages(id) on delete set null,
  attachments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_messages_body_or_attachment check (
    char_length(btrim(body)) > 0 or jsonb_array_length(attachments) > 0
  )
);

create table if not exists public.community_message_reactions (
  message_id uuid not null references public.community_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '👏', '🔥', '🙏')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.community_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.community_messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'misinformation', 'inappropriate', 'other')),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);

create table if not exists public.community_invites (
  id uuid primary key default gen_random_uuid(),
  invite_code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_by uuid not null references auth.users(id) on delete cascade,
  room_id uuid references public.community_rooms(id) on delete cascade,
  target_phone_hash text,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  constraint community_invite_phone_hash_length check (
    target_phone_hash is null or char_length(target_phone_hash) between 32 and 128
  )
);

create index if not exists community_memberships_user_status_idx
  on public.community_memberships (user_id, membership_status, room_id);
create index if not exists community_memberships_room_status_idx
  on public.community_memberships (room_id, membership_status, joined_at desc);
create index if not exists community_messages_room_cursor_idx
  on public.community_messages (room_id, created_at desc, id desc)
  where deleted_at is null;
create index if not exists community_messages_sender_idx
  on public.community_messages (sender_id, created_at desc);
create index if not exists community_message_reports_status_idx
  on public.community_message_reports (status, created_at desc);
create index if not exists community_invites_creator_idx
  on public.community_invites (created_by, created_at desc);

-- This helper deliberately returns only membership state; it never exposes profile phone data.
create or replace function public.is_community_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.community_memberships m
    where m.room_id = p_room_id
      and m.user_id = auth.uid()
      and m.membership_status = 'active'
  );
$$;

create or replace function public.community_room_role(p_room_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.member_role
  from public.community_memberships m
  where m.room_id = p_room_id
    and m.user_id = auth.uid()
    and m.membership_status = 'active'
  limit 1;
$$;

-- Serialize joins per room so concurrent requests cannot exceed the configured member cap.
create or replace function public.enforce_community_room_capacity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_capacity integer;
  v_active_count integer;
begin
  if new.membership_status <> 'active' then
    return new;
  end if;

  perform 1 from public.community_rooms where id = new.room_id for update;
  select max_members into v_capacity
  from public.community_rooms where id = new.room_id;

  if v_capacity is null then
    raise exception 'Community room does not exist';
  end if;

  select count(*) into v_active_count
  from public.community_memberships
  where room_id = new.room_id
    and membership_status = 'active'
    and user_id <> new.user_id;

  if v_active_count >= v_capacity then
    raise exception 'Community room is full' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists community_membership_capacity_guard on public.community_memberships;
create trigger community_membership_capacity_guard
before insert or update of membership_status, room_id
on public.community_memberships
for each row execute function public.enforce_community_room_capacity();

create or replace function public.join_community_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.community_rooms%rowtype;
  v_profile_role text;
  v_member_role text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_room
  from public.community_rooms
  where id = p_room_id
  for update;

  if not found or v_room.status <> 'active' then
    raise exception 'Community room is unavailable';
  end if;

  if v_room.join_policy <> 'open' and not public.is_admin() then
    raise exception 'This room requires an invitation or administrator approval'
      using errcode = '42501';
  end if;

  select role into v_profile_role from public.profiles where id = auth.uid();
  v_member_role := case
    when v_profile_role = 'admin' then 'admin'
    when v_profile_role in ('teacher', 'tutor') then 'teacher'
    else 'student'
  end;

  insert into public.community_memberships (
    room_id, user_id, member_role, membership_status, joined_at
  ) values (
    p_room_id, auth.uid(), v_member_role, 'active', now()
  )
  on conflict (room_id, user_id) do update
    set membership_status = 'active',
        member_role = excluded.member_role,
        joined_at = coalesce(public.community_memberships.joined_at, now()),
        updated_at = now();
end;
$$;

alter table public.community_rooms enable row level security;
alter table public.community_memberships enable row level security;
alter table public.community_messages enable row level security;
alter table public.community_message_reactions enable row level security;
alter table public.community_message_reports enable row level security;
alter table public.community_invites enable row level security;

drop policy if exists community_rooms_read on public.community_rooms;
create policy community_rooms_read on public.community_rooms
for select to authenticated
using (
  public.is_admin()
  or public.is_community_room_member(id)
  or (status = 'active' and join_policy = 'open')
);

drop policy if exists community_rooms_admin_insert on public.community_rooms;
create policy community_rooms_admin_insert on public.community_rooms
for insert to authenticated
with check (public.is_admin() and created_by = auth.uid());

drop policy if exists community_rooms_admin_update on public.community_rooms;
create policy community_rooms_admin_update on public.community_rooms
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists community_rooms_admin_delete on public.community_rooms;
create policy community_rooms_admin_delete on public.community_rooms
for delete to authenticated
using (public.is_admin());

drop policy if exists community_memberships_read on public.community_memberships;
create policy community_memberships_read on public.community_memberships
for select to authenticated
using (
  user_id = auth.uid()
  or public.is_admin()
  or public.is_community_room_member(room_id)
);

drop policy if exists community_memberships_admin_manage on public.community_memberships;
create policy community_memberships_admin_manage on public.community_memberships
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists community_messages_read on public.community_messages;
create policy community_messages_read on public.community_messages
for select to authenticated
using (
  public.is_admin()
  or public.is_community_room_member(room_id)
);

drop policy if exists community_messages_insert on public.community_messages;
create policy community_messages_insert on public.community_messages
for insert to authenticated
with check (
  sender_id = auth.uid()
  and public.is_community_room_member(room_id)
  and (
    public.community_room_role(room_id) in ('teacher', 'moderator', 'admin')
    or exists (
      select 1 from public.community_rooms r
      where r.id = room_id and r.allow_student_posts = true
    )
  )
);

drop policy if exists community_messages_update_own on public.community_messages;
create policy community_messages_update_own on public.community_messages
for update to authenticated
using (
  sender_id = auth.uid()
  and deleted_at is null
  and public.is_community_room_member(room_id)
)
with check (
  sender_id = auth.uid()
  and public.is_community_room_member(room_id)
);

drop policy if exists community_messages_moderate on public.community_messages;
create policy community_messages_moderate on public.community_messages
for update to authenticated
using (
  public.is_admin()
  or public.community_room_role(room_id) in ('teacher', 'moderator')
)
with check (
  public.is_admin()
  or public.community_room_role(room_id) in ('teacher', 'moderator')
);

drop policy if exists community_reactions_read on public.community_message_reactions;
create policy community_reactions_read on public.community_message_reactions
for select to authenticated
using (
  exists (
    select 1 from public.community_messages m
    where m.id = message_id and public.is_community_room_member(m.room_id)
  )
);

drop policy if exists community_reactions_insert_own on public.community_message_reactions;
create policy community_reactions_insert_own on public.community_message_reactions
for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.community_messages m
    where m.id = message_id and m.deleted_at is null
      and public.is_community_room_member(m.room_id)
  )
);

drop policy if exists community_reactions_delete_own on public.community_message_reactions;
create policy community_reactions_delete_own on public.community_message_reactions
for delete to authenticated
using (user_id = auth.uid());

drop policy if exists community_reports_insert_own on public.community_message_reports;
create policy community_reports_insert_own on public.community_message_reports
for insert to authenticated
with check (
  reporter_id = auth.uid()
  and exists (
    select 1 from public.community_messages m
    where m.id = message_id and public.is_community_room_member(m.room_id)
  )
);

drop policy if exists community_reports_moderator_read on public.community_message_reports;
create policy community_reports_moderator_read on public.community_message_reports
for select to authenticated
using (
  public.is_admin()
  or exists (
    select 1 from public.community_messages m
    where m.id = message_id
      and public.community_room_role(m.room_id) in ('teacher', 'moderator')
  )
);

drop policy if exists community_reports_moderator_update on public.community_message_reports;
create policy community_reports_moderator_update on public.community_message_reports
for update to authenticated
using (
  public.is_admin()
  or exists (
    select 1 from public.community_messages m
    where m.id = message_id
      and public.community_room_role(m.room_id) in ('teacher', 'moderator')
  )
)
with check (
  public.is_admin()
  or exists (
    select 1 from public.community_messages m
    where m.id = message_id
      and public.community_room_role(m.room_id) in ('teacher', 'moderator')
  )
);

drop policy if exists community_invites_read_own on public.community_invites;
create policy community_invites_read_own on public.community_invites
for select to authenticated
using (created_by = auth.uid() or accepted_by = auth.uid() or public.is_admin());

drop policy if exists community_invites_create_own on public.community_invites;
create policy community_invites_create_own on public.community_invites
for insert to authenticated
with check (created_by = auth.uid());

-- Invite acceptance is intentionally server-mediated in the next application layer;
-- clients cannot claim another user's invite or rewrite attribution directly.

insert into public.community_rooms (slug, name, description, room_type, join_policy, max_members)
values
  ('general', 'General Community', 'Announcements, study wins and conversations for all SBA students.', 'general', 'open', 50000),
  ('english', 'English Language', 'Comprehension, lexis, oral English and grammar.', 'subject', 'open', 50000),
  ('mathematics', 'Mathematics', 'Build confidence with every calculation.', 'subject', 'open', 50000),
  ('physics', 'Physics', 'Concepts, calculations and exam practice.', 'subject', 'open', 50000),
  ('chemistry', 'Chemistry', 'Reactions, equations and problem solving.', 'subject', 'open', 50000),
  ('biology', 'Biology', 'Understand living systems and master Biology.', 'subject', 'open', 50000)
on conflict (slug) do nothing;

grant select, insert, update, delete on public.community_rooms to authenticated;
grant select, insert, update, delete on public.community_memberships to authenticated;
grant select, insert, update on public.community_messages to authenticated;
grant select, insert, delete on public.community_message_reactions to authenticated;
grant select, insert, update on public.community_message_reports to authenticated;
grant select, insert on public.community_invites to authenticated;
grant execute on function public.is_community_room_member(uuid) to authenticated;
grant execute on function public.community_room_role(uuid) to authenticated;
grant execute on function public.join_community_room(uuid) to authenticated;
