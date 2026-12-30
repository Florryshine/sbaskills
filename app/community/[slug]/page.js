'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useCommunity } from '@/components/community/CommunityProvider';
import { api } from '@/lib/community/client';
import { Spinner, UnreadBadge } from '@/components/community/ui';
import { LiveSessionsPanel } from '@/components/community/CommunitySidebar';

const KIND_ICON = { text: '#', announcements: '📢', live: '🔴' };

// Landing page of a community: channels, pinned announcements and live sessions.
export default function CommunityHomePage() {
  const { slug } = useParams();
  const { communities, unreadByChannel } = useCommunity();
  const community = communities.find((c) => c.slug === slug);
  const [channels, setChannels] = useState(null);
  const [pinned, setPinned] = useState([]);

  useEffect(() => {
    if (!community) return;
    let active = true;
    (async () => {
      try {
        const data = await api.get(`/api/community/communities/${community.id}/channels`);
        if (!active) return;
        setChannels(data.channels || []);
        const announcements = (data.channels || []).find((c) => c.kind === 'announcements');
        if (announcements) {
          const pins = await api.get(`/api/community/channels/${announcements.id}/pins`);
          if (active) setPinned(pins.pinned || []);
        }
      } catch { if (active) setChannels([]); }
    })();
    return () => { active = false; };
  }, [community?.id]);

  if (!community) return null;
  return (
    <div className="mx-auto w-full max-w-3xl overflow-y-auto px-4 py-6">
      <div className="mb-6 flex items-start gap-4">
        <span className="text-5xl" aria-hidden="true">{community.emoji}</span>
        <div>
          <h2 className="text-xl font-extrabold text-brand-dark">{community.name}</h2>
          <p className="mt-1 text-sm text-slate-600">{community.description}</p>
        </div>
      </div>
      <section aria-labelledby="channels" className="mb-8">
        <h3 id="channels" className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Channels</h3>
        {channels === null ? <Spinner /> : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {channels.map((channel) => {
              const unread = unreadByChannel.get(channel.id)?.unread_count || 0;
              return (
                <li key={channel.id}>
                  <Link href={`/community/${community.slug}/c/${channel.slug}`} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 hover:border-brand-blue/40">
                    <span aria-hidden="true" className="text-lg text-slate-400">{KIND_ICON[channel.kind] || '#'}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-slate-800">{channel.name}</span>
                      <span className="block truncate text-xs text-slate-500">{channel.description}</span>
                    </span>
                    <UnreadBadge count={unread} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {pinned.length > 0 && (
        <section className="mb-8" aria-labelledby="announcements">
          <h3 id="announcements" className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">📌 Latest announcements</h3>
          <ul className="space-y-2">
            {pinned.slice(0, 3).map((message) => (
              <li key={message.id}><Link href={`/community/${community.slug}/c/announcements?m=${message.id}`} className="block rounded-2xl border border-amber-100 bg-amber-50/60 px-4 py-3 hover:bg-amber-50"><b className="text-sm text-slate-800">{message.author_name}</b><p className="line-clamp-2 text-sm text-slate-700">{message.content}</p></Link></li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="live-sessions">
        <h3 id="live-sessions" className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Live sessions</h3>
        <div className="rounded-2xl border border-slate-200 bg-white p-4"><LiveSessionsPanel community={community} /></div>
      </section>
    </div>
  );
}
