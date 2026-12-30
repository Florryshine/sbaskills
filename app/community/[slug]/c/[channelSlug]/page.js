'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useCommunity } from '@/components/community/CommunityProvider';
import { ChannelView } from '@/components/community/ChannelView';
import { api } from '@/lib/community/client';
import { Spinner } from '@/components/community/ui';

function ChannelPage() {
  const { slug, channelSlug } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { communities, user, isStaff, isModeratorOf, isMemberOf, membershipOf } = useCommunity();
  const community = communities.find((c) => c.slug === slug);
  const [channels, setChannels] = useState(null);
  const [threadId, setThreadId] = useState(null);

  useEffect(() => {
    if (!community) return;
    let active = true;
    api.get(`/api/community/communities/${community.id}/channels`).then((data) => { if (active) setChannels(data.channels || []); }).catch(() => { if (active) setChannels([]); });
    return () => { active = false; };
  }, [community?.id]);

  const initialMessageId = searchParams.get('m');
  const initialThreadId = searchParams.get('thread');
  useEffect(() => { if (initialThreadId) setThreadId(Number(initialThreadId)); }, [initialThreadId]);

  if (!community || channels === null) return <div className="flex justify-center py-24"><Spinner /></div>;
  const channel = channels.find((c) => c.slug === channelSlug);
  if (!channel) return <div className="p-8 text-center text-sm text-slate-500">Channel not found.</div>;

  return (
    <ChannelView
      community={community}
      channel={channel}
      isStaff={isStaff}
      isModerator={isModeratorOf(community.id)}
      isMember={isMemberOf(community.id)}
      membership={membershipOf(community.id)}
      currentUserId={user?.id}
      initialThreadId={threadId}
      initialMessageId={initialMessageId ? Number(initialMessageId) : null}
      searchOpen={searchParams.get('search') === '1'}
      onCloseSearch={() => { const url = new URL(window.location.href); url.searchParams.delete('search'); window.history.replaceState(null, '', url.toString()); }}
      onOpenThread={(id) => {
        // Desktop: side panel in place. Mobile: dedicated thread page.
        if (id && !window.matchMedia('(min-width: 1024px)').matches) {
          router.push(`/community/${slug}/t/${id}`);
          return;
        }
        setThreadId(id);
        const url = new URL(window.location.href);
        if (id) url.searchParams.set('thread', String(id)); else url.searchParams.delete('thread');
        window.history.replaceState(null, '', url.toString());
      }}
    />
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="flex justify-center py-24"><Spinner /></div>}>
      <ChannelPage />
    </Suspense>
  );
}
