'use client';

import { useEffect, useState } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { useCommunity } from '@/components/community/CommunityProvider';
import { api, describeError } from '@/lib/community/client';
import { CommunitySidebar } from '@/components/community/CommunitySidebar';
import { Spinner } from '@/components/community/ui';

// Shell for one community: sidebar (drawer on mobile) + content pane.
function SearchButton({ pathname }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const open = searchParams.get('search') === '1';
  const toggle = () => {
    const url = new URL(window.location.href);
    if (open) url.searchParams.delete('search'); else url.searchParams.set('search', '1');
    router.replace(url.toString());
  };
  void pathname;
  return <button type="button" onClick={toggle} aria-label={open ? 'Close search' : 'Search this community'} aria-expanded={open} className="rounded-full p-2 text-slate-600 hover:bg-slate-100 lg:hidden">🔍</button>;
}

export default function CommunityShellLayout({ children }) {
  const { slug } = useParams();
  const pathname = usePathname();
  const router = useRouter();
  const { communities, loading, user } = useCommunity();
  const [channels, setChannels] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState(null);
  const community = communities.find((c) => c.slug === slug);

  useEffect(() => { setMenuOpen(false); }, [pathname]);

  useEffect(() => {
    if (!community) return;
    let active = true;
    api.get(`/api/community/communities/${community.id}/channels`).then((data) => { if (active) setChannels(data.channels || []); }).catch((err) => { if (active) setError(describeError(err)); });
    return () => { active = false; };
  }, [community?.id]);

  if (loading || !user) return <div className="flex justify-center py-24"><Spinner /></div>;
  if (!community) return <div className="p-8 text-center text-sm text-slate-500">Community not found. <Link href="/community" className="text-brand-blue underline">Back to communities</Link></div>;

  const currentChannel = channels?.find((c) => pathname.includes(`/c/${c.slug}`));

  return (
    // The sticky navbar measures 69px (py-3 + h-11 logo + 1px border); sizing
    // the shell to anything else either clips the composer or adds dead scroll.
    <div className="flex h-[calc(100dvh-69px)] overflow-hidden">
      <CommunitySidebar community={community} channels={channels || []} open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 lg:px-4">
          <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open community menu" aria-expanded={menuOpen} className="rounded-full p-2 text-slate-600 hover:bg-slate-100 lg:hidden">
            <span className="block h-0.5 w-5 bg-current" /><span className="mt-1 block h-0.5 w-5 bg-current" /><span className="mt-1 block h-0.5 w-5 bg-current" />
          </button>
          {currentChannel ? (
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-extrabold text-brand-dark"><span aria-hidden="true" className="mr-1 text-slate-400">{currentChannel.kind === 'announcements' ? '📢' : currentChannel.kind === 'live' ? '🔴' : '#'}</span>{currentChannel.name}</h1>
              <p className="truncate text-xs text-slate-500">{currentChannel.description}</p>
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-extrabold text-brand-dark"><span className="mr-1" aria-hidden="true">{community.emoji}</span>{community.name}</h1>
              <p className="truncate text-xs text-slate-500">{community.description}</p>
            </div>
          )}
          {currentChannel && currentChannel.kind !== 'live' && <SearchButton pathname={pathname} />}
          <Link href="/community" className="hidden rounded-full px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 sm:block">All communities</Link>
        </header>
        {error && <p className="bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p>}
        {channels === null && !error ? <div className="flex justify-center py-24"><Spinner /></div> : children}
      </div>
    </div>
  );
}
