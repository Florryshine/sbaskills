'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import { useCommunityData } from '@/lib/community/client';
import { isCommunityStaff } from '@/lib/community/shared';

const CommunityContext = createContext(null);

export function CommunityProvider({ children }) {
  const router = useRouter();
  const supabase = createBrowserClient();
  const [session, setSession] = useState({ loading: true, user: null, profile: null });
  const data = useCommunityData();

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (active) setSession({ loading: false, user: null, profile: null }); return; }
      const { data: profile } = await supabase.from('profiles').select('id, role, full_name, avatar_url').eq('id', user.id).maybeSingle();
      if (active) setSession({ loading: false, user, profile: profile || { id: user.id, role: 'student', full_name: '', avatar_url: null } });
    })();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, current) => {
      if (!current?.user) router.push('/login?next=/community');
    });
    return () => { active = false; listener?.subscription.unsubscribe(); };
  }, [router, supabase]);

  const value = useMemo(() => {
    const role = session.profile?.role;
    const isStaff = isCommunityStaff(role);
    const membershipOf = (communityId) => data.communities.find((c) => c.id === communityId)?.membership || null;
    return {
      ...session,
      ...data,
      isStaff,
      isAdmin: role === 'admin',
      isModeratorOf: (communityId) => isStaff || membershipOf(communityId)?.role === 'moderator',
      isMemberOf: (communityId) => isStaff || membershipOf(communityId)?.status === 'active',
      membershipOf,
    };
  }, [session, data]);

  return <CommunityContext.Provider value={value}>{children}</CommunityContext.Provider>;
}

export function useCommunity() {
  const ctx = useContext(CommunityContext);
  if (!ctx) throw new Error('useCommunity must be used inside CommunityProvider');
  return ctx;
}

export function useCommunityApi() {
  const { refreshUnread, reload } = useCommunity();
  return useCallback(() => { refreshUnread(); }, [refreshUnread, reload]);
}
