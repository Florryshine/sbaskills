'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useCommunity } from '@/components/community/CommunityProvider';
import { ThreadView } from '@/components/community/ThreadView';
import { ChannelView } from '@/components/community/ChannelView';
import { api, useChannelMessages, describeError } from '@/lib/community/client';
import { Spinner, useMediaQuery } from '@/components/community/ui';

function ThreadPage() {
  const searchParams = useSearchParams();
  const highlightId = searchParams?.get?.('m') || null;
  const { slug, messageId } = useParams();
  const router = useRouter();
  const { communities, user, isStaff, isModeratorOf, isMemberOf, membershipOf } = useCommunity();
  const community = communities.find((c) => c.slug === slug);
  const [channels, setChannels] = useState(null);
  const [channel, setChannel] = useState(null);

  useEffect(() => {
    if (!community) return;
    let active = true;
    (async () => {
      try {
        const data = await api.get(`/api/community/communities/${community.id}/channels`);
        if (!active) return;
        setChannels(data.channels || []);
        const thread = await api.get(`/api/community/messages/${messageId}/thread`);
        if (!active) return;
        const rootChannelId = thread.rows?.[0]?.channel_id;
        setChannel((data.channels || []).find((c) => c.id === rootChannelId) || (data.channels || [])[1] || null);
      } catch (error) { setChannels([]); setChannel(null); }
    })();
    return () => { active = false; };
  }, [community?.id, messageId]);

  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [reloadKey, setReloadKey] = useState(0);
  const load = () => setReloadKey((k) => k + 1);
  if (!community || channels === null || channel === null) return <div className="flex justify-center py-24"><Spinner /></div>;

  if (isDesktop) {
    return (
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <ChannelView community={community} channel={channel} isStaff={isStaff} isModerator={isModeratorOf(community.id)} isMember={isMemberOf(community.id)} membership={membershipOf(community.id)} currentUserId={user?.id} initialThreadId={Number(messageId)} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <button type="button" onClick={() => router.push(`/community/${slug}/c/${channel.slug}`)} className="rounded-full px-3 py-1.5 text-sm font-semibold text-brand-blue hover:bg-blue-50">← Back</button>
        <span className="truncate text-sm font-bold text-slate-700">{channel.name}</span>
      </div>
      <ThreadView key={reloadKey} community={community} channel={channel} rootId={Number(messageId)} highlightId={highlightId} isStaff={isStaff} isModerator={isModeratorOf(community.id)} isMember={isMemberOf(community.id)} membership={membershipOf(community.id)}
        onMessage={async (body) => { const data = await api.post('/api/community/messages', { channelId: channel.id, communityId: community.id, ...body }); return data.message; }}
        onReact={async (id, emoji, active) => { await api.post(`/api/community/messages/${id}/react`, { emoji, active }); load(); }}
        onDelete={async (id, reason) => { await api.delete(`/api/community/messages/${id}`, { reason }); load(); }} onReport={async (id, reason, details) => { await api.post(`/api/community/messages/${id}/report`, { reason, details }); }} />
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Spinner /></div>}><ThreadPage /></Suspense>;
}
