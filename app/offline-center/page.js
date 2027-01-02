'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { OFFLINE_QUESTION_CACHE_KEY, parseOfflineQuestionSnapshot } from '@/lib/pwa/offline-question-cache';

const QUICK_LINKS = [
  { href: '/', label: 'Homepage' },
  { href: '/jamb', label: 'JAMB learning' },
  { href: '/community', label: 'Community' },
  { href: '/tools/past-questions', label: 'Past questions' },
];

export default function OfflineCenterPage() {
  const [storage, setStorage] = useState(null);
  const [savedQuestions, setSavedQuestions] = useState(null);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const refresh = async () => {
      setIsOnline(navigator.onLine);
      const snapshot = parseOfflineQuestionSnapshot(localStorage.getItem(OFFLINE_QUESTION_CACHE_KEY));
      setSavedQuestions(snapshot);
      if (navigator.storage?.estimate) {
        const estimate = await navigator.storage.estimate();
        setStorage(estimate);
      }
    };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, []);

  const clearQuestions = () => {
    localStorage.removeItem(OFFLINE_QUESTION_CACHE_KEY);
    setSavedQuestions(null);
  };

  const usedMb = storage ? (storage.usage / 1024 / 1024).toFixed(1) : null;
  const quotaMb = storage ? (storage.quota / 1024 / 1024).toFixed(0) : null;

  return (
    <main className="mx-auto min-h-[70vh] max-w-4xl px-4 py-8">
      <header className="rounded-3xl bg-brand-blue p-6 text-white sm:p-8">
        <p className="text-xs font-bold uppercase tracking-widest text-brand-yellow">Study with or without data</p>
        <h1 className="mt-2 text-3xl font-extrabold">Offline Centre</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">SBA keeps recently visited public pages available where your browser permits. Save a past-question set before going offline. Private community messages are not cached yet, to protect account privacy on shared phones.</p>
        <span className="mt-4 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{isOnline ? '● Connected' : '● Offline'}</span>
      </header>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-extrabold text-brand-blue">Your saved learning</h2>
        {savedQuestions ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-slate-800">{savedQuestions.questions.length} past questions saved on this device</p>
              <p className="mt-1 text-xs text-slate-500">Saved {new Date(savedQuestions.savedAt).toLocaleString()}</p>
            </div>
            <button onClick={clearQuestions} className="rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-red-600">Remove saved questions</button>
          </div>
        ) : <p className="mt-2 text-sm text-slate-500">No past-question set saved yet. Open Past Questions, run a search and tap “Save for offline”.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/tools/past-questions" className="rounded-full bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-dark">Open past questions</Link>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-extrabold text-brand-blue">Pages to visit before going offline</h2>
        <p className="mt-1 text-sm text-slate-500">Open each page while connected. SBA’s service worker will try to keep a recent copy for your next visit.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {QUICK_LINKS.map((item) => <Link key={item.href} href={item.href} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-brand-blue hover:bg-slate-50">{item.label} →</Link>)}
        </div>
      </section>

      <section className="mt-6 rounded-2xl bg-slate-100 p-5">
        <h2 className="font-bold text-slate-800">Device storage</h2>
        <p className="mt-1 text-sm text-slate-600">{usedMb !== null ? `${usedMb} MB used of an estimated ${quotaMb} MB browser storage quota (shared with other site data).` : 'Your browser does not expose storage estimates.'}</p>
        <p className="mt-2 text-xs leading-5 text-slate-500">Browser storage can be cleared by device settings or automatically under storage pressure. For important PDFs and videos, use the device’s normal download option as well.</p>
      </section>
    </main>
  );
}
