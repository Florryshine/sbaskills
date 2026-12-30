'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { useCommunity } from '@/components/community/CommunityProvider';
import { api, describeError } from '@/lib/community/client';
import { Spinner, EmptyState, UnreadBadge } from '@/components/community/ui';

export default function CommunityDirectory() {
  const router = useRouter();
  const { communities, loading, user, unreadByCommunity, reload } = useCommunity();
  const [joining, setJoining] = useState(null);

  if (loading || !user) return <div className="flex justify-center py-24"><Spinner /></div>;

  const joined = communities.filter((c) => c.membership?.status === 'active');
  const pending = communities.filter((c) => c.membership?.status === 'pending');
  const discover = communities.filter((c) => !c.membership);

  const join = async (community) => {
    setJoining(community.id);
    try {
      const data = await api.post(`/api/community/communities/${community.id}/join`);
      await reload();
      if (data.status === 'active') { toast.success(`Welcome to ${community.name}`); router.push(`/community/${community.slug}`); }
      else toast.message('Your request was sent. A moderator will approve it.');
    } catch (error) { toast.error(describeError(error)); }
    finally { setJoining(null); }
  };

  const Card = ({ community, action }) => (
    <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
      <div className="flex items-start gap-3">
        <span className="text-3xl" aria-hidden="true">{community.emoji}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-extrabold text-brand-dark">{community.name}</h3>
          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{community.description}</p>
        </div>
        <UnreadBadge count={unreadByCommunity.get(community.id)} />
      </div>
      <div className="mt-3 flex items-center justify-between">
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">{community.kind === 'general' ? 'Everyone' : community.kind}</span>
        {action}
      </div>
    </article>
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-extrabold text-brand-dark sm:text-3xl">SBA Community</h1>
        <p className="mt-1 text-sm text-slate-500">Learn together. Ask questions, share materials and join live lessons with tutors.</p>
      </header>

      <section aria-labelledby="your-communities">
        <h2 id="your-communities" className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">Your communities</h2>
        {joined.length === 0 ? <EmptyState icon="🎓" title="You have not joined a community yet" hint="Start with the General Community — everyone belongs there." /> : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {joined.map((community) => <Card key={community.id} community={community} action={<Link href={`/community/${community.slug}`} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white">Open</Link>} />)}
          </div>
        )}
      </section>

      {pending.length > 0 && (
        <section className="mt-8" aria-labelledby="pending">
          <h2 id="pending" className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">Waiting for approval</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{pending.map((community) => <Card key={community.id} community={community} action={<span className="text-xs font-semibold text-amber-600">Request sent</span>} />)}</div>
        </section>
      )}

      {discover.length > 0 && (
        <section className="mt-8" aria-labelledby="discover">
          <h2 id="discover" className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">Discover</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {discover.map((community) => (
              <Card key={community.id} community={community} action={
                <button type="button" disabled={joining === community.id} onClick={() => join(community)} className="rounded-full border-2 border-brand-blue px-4 py-2 text-sm font-bold text-brand-blue hover:bg-brand-blue hover:text-white disabled:opacity-50">
                  {joining === community.id ? 'Joining…' : community.join_policy === 'approval' ? 'Request to join' : 'Join'}
                </button>
              } />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
