-- Qualify correlated outer columns explicitly; prevent cross-community channel/message mismatches.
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
        and c.community_id = public.community_messages.community_id
        and not c.is_archived and not c.is_locked
    )
    and (
      public.community_is_staff()
      or exists (
        select 1 from public.community_channels c
        where c.id = public.community_messages.channel_id
          and c.community_id = public.community_messages.community_id
          and c.kind <> 'announcements'
      )
    )
    and (is_announcement = false or public.community_is_staff())
  );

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
  );
