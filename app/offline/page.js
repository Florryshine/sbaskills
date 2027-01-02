import Link from 'next/link';

export const metadata = {
  title: 'Offline Learning',
  description: 'Access previously loaded Shiney Brain Academy pages and saved learning materials offline.',
};

export default function OfflinePage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12">
      <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <p className="text-sm font-bold uppercase tracking-widest text-brand-yellow">Shiney Brain Academy</p>
        <h1 className="mt-3 text-3xl font-extrabold text-brand-blue">You’re offline</h1>
        <p className="mt-3 leading-7 text-slate-600">Your connection is unavailable. You can still open pages you visited before, review your saved past-question set, and access files you downloaded to this device.</p>
        <div className="mt-7 grid gap-3 sm:grid-cols-2">
          <Link href="/tools/past-questions" className="rounded-xl bg-brand-blue px-5 py-3 text-center font-bold text-white">Saved past questions</Link>
          <Link href="/offline-center" className="rounded-xl border border-brand-blue px-5 py-3 text-center font-bold text-brand-blue">Offline centre</Link>
          <Link href="/" className="rounded-xl border border-slate-200 px-5 py-3 text-center font-semibold text-slate-700">Homepage</Link>
          <Link href="/community" className="rounded-xl border border-slate-200 px-5 py-3 text-center font-semibold text-slate-700">Community</Link>
        </div>
        <p className="mt-7 text-xs leading-5 text-slate-500">Pages and question sets must have been loaded or saved while you had internet. Live sessions, new messages and fresh exam submissions need a connection.</p>
      </div>
    </main>
  );
}
