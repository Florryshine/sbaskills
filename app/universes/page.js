import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { STUDENT_UNIVERSES } from '@/lib/studentExperience';

export default function UniversesPage() {
  return (
    <>
    <Navbar />
    <main className="min-h-screen bg-slate-50">
      <section className="bg-brand-blue text-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <Link href="/dashboard" className="text-sm font-semibold text-blue-200 hover:text-white">← My student home</Link>
          <p className="mt-8 text-xs font-extrabold uppercase tracking-[0.22em] text-brand-yellow">SHINEY BRAIN ACADEMY</p>
          <h1 className="mt-3 text-4xl font-black sm:text-5xl">Choose your universe.</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-blue-100">
            Every universe brings the right learning, practice and support together for the goal you are working towards.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {STUDENT_UNIVERSES.map((universe) => (
            <Link
              key={universe.id}
              href={universe.href}
              className="group flex min-h-64 flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:border-brand-blue hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-blue"
            >
              <span className="text-4xl" aria-hidden="true">{universe.icon}</span>
              <p className="mt-5 text-xs font-extrabold uppercase tracking-wider text-brand-yellow">{universe.subtitle}</p>
              <h2 className="mt-2 text-2xl font-black text-brand-blue">{universe.title}</h2>
              <p className="mt-3 flex-1 text-sm leading-6 text-slate-600">{universe.description}</p>
              <span className="mt-5 text-sm font-extrabold text-brand-blue group-hover:underline">Enter universe →</span>
            </Link>
          ))}
        </div>
      </section>
    </main>
    <Footer />
    </>
  );
}
