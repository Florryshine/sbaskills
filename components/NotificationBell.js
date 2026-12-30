'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { createBrowserClient } from '@/lib/supabase';

export default function NotificationBell() {
  const supabase = createBrowserClient();
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;

    let notificationChannel = null;
    let currentUserId = null;

    async function loadUnread() {
      const { data: auth } = await supabase.auth.getUser();
      if (!active) return;

      if (!auth?.user) {
        currentUserId = null;
        setUnread(0);
        return;
      }

      if (currentUserId !== auth.user.id) {
        currentUserId = auth.user.id;
        if (notificationChannel) supabase.removeChannel(notificationChannel);
        const topic = `student-notifications-${auth.user.id}`;
        try {
          notificationChannel = supabase
            .channel(topic)
            .on('postgres_changes', {
              event: '*',
              schema: 'public',
              table: 'student_notifications',
              filter: `user_id=eq.${auth.user.id}`,
            }, () => {
              loadUnread();
            })
            .subscribe();
        } catch (error) {
          // Realtime caches channels by name; if a previous mount has not finished
          // tearing down its subscription, keep the existing channel instead of
          // attaching callbacks to an already-subscribed one (which throws).
          notificationChannel = supabase.getChannels().find((channel) => channel.topic === topic) || null;
        }
      }

      const { count, error } = await supabase
        .from('student_notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', auth.user.id)
        .is('read_at', null);

      if (active) setUnread(error ? 0 : (count || 0));
    }

    loadUnread();

    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      loadUnread();
    });

    const handleNotificationChange = () => loadUnread();
    window.addEventListener('sba-notifications-changed', handleNotificationChange);
    // Fallback: refresh the badge periodically while the tab is visible, so a
    // missed Realtime event (or Realtime being unavailable) never leaves a stale count.
    const refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') loadUnread();
    }, 60000);

    return () => {
      active = false;
      clearInterval(refreshTimer);
      listener?.subscription.unsubscribe();
      if (notificationChannel) supabase.removeChannel(notificationChannel);
      window.removeEventListener('sba-notifications-changed', handleNotificationChange);
    };
  }, [pathname]);

  return (
    <Link
      href="/notifications"
      aria-label={unread ? `Notifications: ${unread} unread` : 'Notifications'}
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition hover:bg-blue-50 hover:text-brand-blue"
    >
      <span aria-hidden="true" className="text-lg leading-none">🔔</span>
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-1 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-black leading-[18px] text-white shadow-sm">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
