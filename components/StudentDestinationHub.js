import Link from 'next/link';
import { STUDENT_DESTINATIONS } from '@/lib/studentExperience';

export default function StudentDestinationHub() {
  return (
    <section aria-labelledby="student-destinations-heading" className="mb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-brand-yellow">YOUR SBA DESTINATIONS</p>
          <h2 id="student-destinations-heading" className="mt-1 text-2xl font-black text-brand-blue">Where would you like to go?</h2>
          <p className="mt-1 text-sm text-slate-500">Your tools and learning experiences are grouped by what you want to do.</p>
        </div>
        <Link href="/universes" className="rounded-xl border border-blue-100 bg-white px-4 py-2 text-sm font-extrabold text-brand-blue hover:bg-blue-50">
          Switch universe →
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {STUDENT_DESTINATIONS.map((destination) => (
          <Link
            key={destination.id}
            href={destination.href}
            className="group flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-blue hover:shadow-md"
          >
            <span className="text-2xl" aria-hidden="true">{destination.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold text-slate-900 group-hover:text-brand-blue">{destination.title}</span>
              <span className="mt-1 block text-xs leading-5 text-slate-500">{destination.description}</span>
            </span>
            <span className="text-sm font-bold text-brand-blue" aria-hidden="true">→</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
