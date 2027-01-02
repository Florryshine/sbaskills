'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import { createBrowserClient } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import NotificationBell from '@/components/NotificationBell';

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const router = useRouter();
  const supabase = createBrowserClient();

  useEffect(() => {
    async function getUser() {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single();
        setRole(profile?.role || 'student');
      }
    }
    getUser();

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, session) => {
      setUser(session?.user || null);
      if (session?.user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', session.user.id)
          .single();
        setRole(profile?.role || 'student');
      } else {
        setRole(null);
      }
    });

    return () => listener?.subscription.unsubscribe();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/');
  };

  return (
    <header className="sticky top-0 z-50 border-b border-blue-100 bg-white/95 backdrop-blur shadow-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">

        {/* SBA Logo */}
        <Link href="/" className="flex items-center gap-3" aria-label="Shiney Brain Academy home">
          <img
            src="https://user24606.cn.imgto.link/public/20260926/1003107782.avif?v=2"
            alt="Shiney Brain Academy"
            width="190"
            height="44"
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-11 w-auto max-w-[190px] object-contain"
          />
          <span className="sr-only">Shiney Brain Academy</span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden min-w-0 max-w-[calc(100%-205px)] items-center gap-3 overflow-x-auto whitespace-nowrap md:flex [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {role === 'student' ? (
            <>
              <Link href="/dashboard" className="text-sm font-bold text-brand-blue">My Home</Link>
              <Link href="/universes" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Universes</Link>
              <Link href="/community" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Community</Link>
              <Link href="/games" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Games</Link>
              <Link href="/tools" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Tools</Link>
              <Link href="/premium" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Premium</Link>
              <details className="group relative">
                <summary className="cursor-pointer list-none text-sm font-medium text-slate-600 hover:text-brand-blue">More ▾</summary>
                <div className="absolute right-0 top-full z-50 mt-2 grid w-56 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <Link href="/library" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">📖 Library</Link>
                  <Link href="/flashcards" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🧠 Flashcards</Link>
                  <Link href="/audio" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🎧 Audio & podcasts</Link>
                  <Link href="/leaderboard" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🏆 Leaderboard</Link>
                  <Link href="/achievements" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🏅 Achievements</Link>
                  <Link href="/store" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🏪 Rewards store</Link>
                  <Link href="/invite" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🎁 Invite friends</Link>
                  <Link href="/student-profile" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">👤 My profile</Link>
                  <Link href="/notifications" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">🔔 Notifications</Link>
                  <Link href="/offline-center" className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50">📥 Offline learning</Link>
                </div>
              </details>
            </>
          ) : (
            <>
          <Link href="/" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Home</Link>
          <Link href="/courses" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Courses</Link>
          <Link href="/community" aria-label="Community" title="Community" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-50 px-3 py-2 text-sm font-bold text-brand-blue transition hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-blue">💬 Community</Link>
          <Link href="/invite" className="text-sm font-bold text-brand-blue transition hover:text-brand-yellow">🎁 Invite Friends</Link>
          <Link href="/blog" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Blog</Link>
          <Link href="/audio" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Audio</Link>
          <Link href="/podcasts" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">🎙️ Podcasts</Link>
          <Link href="/flashcards" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">📚 Flashcards</Link>
          <Link href="/leaderboard" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">🏅 Board</Link>
          <Link href="/store" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">🏪 Store</Link>
          <Link href="/library" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">📚 Library</Link>
          <Link href="/games" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">🎮 Games</Link>
          <Link href="/tools" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">🛠️ Tools</Link>
          <Link href="/challenge" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">⚡ Challenge</Link>
          <Link href="/about" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">About</Link>
          <Link href="/quizzes" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">📝 Quizzes</Link>
          <Link href="/contact" className="text-sm font-medium text-slate-600 transition hover:text-brand-blue">Contact</Link>
            </>
          )}

          {user ? (
            <>
              <NotificationBell />
              {role === 'tutor' && (
                <Link href="/tutor" className="text-sm font-bold text-green-600 hover:text-green-700">🎓 Tutor</Link>
              )}
              {role === 'admin' && (
                <Link href="/admin/dashboard" className="text-sm font-bold text-red-600 hover:text-red-700">⚙️ Admin</Link>
              )}
              {role !== 'student' && <Link href="/dashboard" className="text-sm font-medium text-slate-600 hover:text-brand-blue">Dashboard</Link>}
              <button onClick={handleLogout} className="text-sm font-medium text-slate-600 hover:text-red-600 transition">Logout</button>
            </>
          ) : (
            <>
              <Link href="/login" className="rounded-full border border-brand-blue px-4 py-2 text-sm font-semibold text-brand-blue transition hover:bg-brand-blue hover:text-white">Login</Link>
              <Link href="/register" className="rounded-full bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-dark transition hover:opacity-90 shadow-sm">Get Started</Link>
            </>
          )}
        </nav>

        {/* Mobile hamburger */}
        <div className="flex items-center gap-2 md:hidden">
          {user && <NotificationBell />}
          <button
            className="flex flex-col gap-1.5 p-2"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle menu"
          >
            <span className={`block h-0.5 w-6 bg-brand-blue transition-all ${menuOpen ? 'rotate-45 translate-y-2' : ''}`} />
            <span className={`block h-0.5 w-6 bg-brand-blue transition-all ${menuOpen ? 'opacity-0' : ''}`} />
            <span className={`block h-0.5 w-6 bg-brand-blue transition-all ${menuOpen ? '-rotate-45 -translate-y-2' : ''}`} />
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {menuOpen && (
        <div className="border-t border-blue-100 bg-white px-4 pb-6 pt-4 md:hidden shadow-lg">
          <nav className="flex flex-col gap-4">
            {role === 'student' ? (
              <>
                <Link href="/dashboard" onClick={() => setMenuOpen(false)} className="text-sm font-bold text-brand-blue">🏠 My Home</Link>
                <Link href="/universes" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🌍 Choose a universe</Link>
                <Link href="/community" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">💬 Community</Link>
                <Link href="/games" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🎮 Games</Link>
                <Link href="/tools" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🛠️ Tools</Link>
                <Link href="/premium" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">⭐ Premium</Link>
                <details className="rounded-xl border border-slate-100 px-3 py-2">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-700">More student services</summary>
                  <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 pl-2">
                    <Link href="/library" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">📖 Library</Link>
                    <Link href="/flashcards" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🧠 Flashcards</Link>
                    <Link href="/audio" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🎧 Audio & podcasts</Link>
                    <Link href="/leaderboard" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🏆 Leaderboard</Link>
                    <Link href="/achievements" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🏅 Achievements</Link>
                    <Link href="/store" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🏪 Rewards store</Link>
                    <Link href="/invite" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🎁 Invite friends</Link>
                    <Link href="/student-profile" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">👤 My profile</Link>
                    <Link href="/notifications" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">🔔 Notifications</Link>
                    <Link href="/offline-center" onClick={() => setMenuOpen(false)} className="text-sm text-slate-600">📥 Offline learning</Link>
                  </div>
                </details>
              </>
            ) : (
              <>
            <Link href="/" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🏠 Home</Link>
            <Link href="/courses" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📚 Courses</Link>
            <Link href="/community" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">💬 Community</Link>
            <Link href="/invite" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-brand-blue hover:text-brand-yellow">🎁 Invite Friends</Link>
            <Link href="/blog" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📝 Blog</Link>
            <Link href="/audio" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🎵 Audio</Link>
            <Link href="/podcasts" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🎙️ Podcasts</Link>
            <Link href="/flashcards" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📚 Flashcards</Link>
            <Link href="/leaderboard" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🏅 Leaderboard</Link>
            <Link href="/store" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🏪 Store</Link>
            <Link href="/library" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📚 Library</Link>
            <Link href="/games" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🎮 Games</Link>
            <Link href="/quizzes" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📝 Quizzes</Link>
            <Link href="/tools" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">🛠️ Tools</Link>
            <Link href="/challenge" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">⚡ Daily Challenge</Link>
            <Link href="/about" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">About</Link>
            <Link href="/contact" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📞 Contact</Link>
              </>
            )}

            {user ? (
              <>
                <Link href="/notifications" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-brand-blue hover:text-brand-blue">🔔 Notifications</Link>
                {role === 'tutor' && <Link href="/tutor" onClick={() => setMenuOpen(false)} className="text-sm font-bold text-green-600">🎓 Tutor Dashboard</Link>}
                {role === 'admin' && <Link href="/admin/dashboard" onClick={() => setMenuOpen(false)} className="text-sm font-bold text-red-600">⚙️ Admin Panel</Link>}
                {role !== 'student' && <Link href="/dashboard" onClick={() => setMenuOpen(false)} className="text-sm font-semibold text-slate-700 hover:text-brand-blue">📊 Dashboard</Link>}
                <button onClick={() => { handleLogout(); setMenuOpen(false); }} className="text-sm font-semibold text-red-600 text-left">Logout</button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setMenuOpen(false)} className="rounded-full border border-brand-blue px-4 py-3 text-center text-sm font-bold text-brand-blue hover:bg-brand-blue hover:text-white transition">Login</Link>
                <Link href="/register" onClick={() => setMenuOpen(false)} className="rounded-full bg-brand-yellow px-4 py-3 text-center text-sm font-bold text-brand-dark hover:opacity-90 transition">Get Started Free</Link>
              </>
            )}
            <div className="mt-2 border-t border-slate-100 pt-4">
              <p className="text-xs text-slate-400">📞 08138082009 · 09053626207</p>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
