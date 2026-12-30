'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useCommunity } from '@/components/community/CommunityProvider';
const LiveRoom = dynamic(() => import('@/components/community/LiveRoom').then((m) => m.LiveRoom), { ssr: false, loading: () => <div className="flex justify-center py-24"><Spinner /></div> });
import { api, describeError } from '@/lib/community/client';
import { Spinner, EmptyState } from '@/components/community/ui';

function LiveRoomPage() {
  const { sessionId } = useParams();
  const { user, isStaff, communities } = useCommunity();
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await api.get(`/api/community/live/session?sessionId=${sessionId}`);
        if (active) setSession(list.session);
      } catch (err) { if (active) setError(describeError(err)); }
    })();
    return () => { active = false; };
  }, [sessionId]);

  if (error) return <div className="p-6"><EmptyState icon="🔴" title="Could not open the live room" hint={error} /></div>;
  if (!session || !user) return <div className="flex justify-center py-24"><Spinner /></div>;
  const community = communities.find((c) => c.id === session.community_id);
  if (!community) return <div className="p-6"><EmptyState icon="🔒" title="Join this community first" hint="Live sessions are for members only." /></div>;
  return <LiveRoom session={session} community={community} isStaff={isStaff} user={user} />;
}

export default function Page() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Spinner /></div>}><LiveRoomPage /></Suspense>;
}
