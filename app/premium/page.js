import Link from 'next/link';

export const metadata = {
  title: 'JAMB 2027 Premium Class',
  description: 'Discover the Shiney Brain Academy JAMB 2027 Premium preparation programme with Mentor Florryshine.',
  alternates: { canonical: 'https://shineybrainacademy.com.ng/premium' },
};

const benefits = [
  ['Live lessons', 'Join scheduled teaching sessions and learn with SBA tutors.'],
  ['Four core subjects', 'English, Biology, Chemistry and Physics.'],
  ['CBT practice and mocks', 'Build exam confidence through regular practice and mock examinations.'],
  ['Question Gym', 'Practise questions and strengthen your speed, accuracy and understanding.'],
  ['Structured study', 'Follow guided learning activities and study resources.'],
  ['Student community', 'Learn alongside other candidates and get academic support.'],
];

export default function PremiumPage() {
  const videoUrl = process.env.NEXT_PUBLIC_SBA_PREMIUM_VSL_URL;
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <section className="bg-brand-blue px-4 py-14 text-white sm:py-20">
        <div className="mx-auto max-w-5xl text-center">
          <span className="inline-flex rounded-full bg-brand-yellow/20 px-4 py-2 text-xs font-extrabold uppercase tracking-[.16em] text-brand-yellow">Shiney Brain Academy · JAMB 2027</span>
          <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-black leading-tight sm:text-5xl lg:text-6xl">Prepare with a plan. <span className="text-brand-yellow">Work towards your best JAMB result.</span></h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-blue-100 sm:text-lg">Discover the SBA Premium preparation programme led by Mentor Florryshine.</p>
          <a href="#programme" className="mt-8 inline-flex rounded-full bg-brand-yellow px-7 py-3.5 text-sm font-extrabold text-brand-dark shadow-lg transition hover:scale-[1.02]">Explore the Premium Class ↓</a>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-12 sm:py-16" aria-labelledby="video-heading">
        <div className="text-center">
          <p className="text-xs font-extrabold uppercase tracking-widest text-blue-700">A message from your mentor</p>
          <h2 id="video-heading" className="mt-2 text-2xl font-black text-slate-900 sm:text-3xl">Watch how the programme works</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-slate-600">Watch this short introduction to understand what is included, how learning works and how to join.</p>
        </div>
        <div className="mt-7 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-xl">
          {videoUrl ? (
            <video className="aspect-video w-full" controls playsInline preload="metadata" src={videoUrl}>Your browser does not support HTML video.</video>
          ) : (
            <div className="flex aspect-video flex-col items-center justify-center px-6 text-center text-white">
              <span className="text-5xl" aria-hidden="true">▶</span>
              <p className="mt-4 text-lg font-bold">Mentor Florryshine’s programme introduction</p>
              <p className="mt-2 max-w-md text-sm text-slate-300">The video will appear here when its media URL is configured.</p>
            </div>
          )}
        </div>
      </section>

      <section id="programme" className="bg-white px-4 py-14 sm:py-16">
        <div className="mx-auto max-w-5xl">
          <div className="text-center">
            <p className="text-xs font-extrabold uppercase tracking-widest text-blue-700">Inside the programme</p>
            <h2 className="mt-2 text-3xl font-black text-slate-900">More than just reading</h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-slate-600">A guided preparation experience designed to help students learn consistently, practise and stay accountable.</p>
          </div>
          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {benefits.map(([title, description], index) => (
              <article key={title} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-sm font-black text-blue-800">0{index + 1}</span>
                <h3 className="mt-4 font-extrabold text-slate-900">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 py-14 sm:py-16">
        <div className="mx-auto max-w-4xl rounded-3xl bg-brand-blue p-7 text-center text-white shadow-xl sm:p-12">
          <p className="text-xs font-extrabold uppercase tracking-widest text-brand-yellow">Premium class</p>
          <h2 className="mt-3 text-3xl font-black">Start with the monthly plan</h2>
          <p className="mt-3 text-blue-100">Monthly access · ₦2,000</p>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-blue-100">Your premium access is tied to your SBA student account. Sign in or create an account to continue.</p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/register?next=%2Fpremium" className="rounded-full bg-brand-yellow px-7 py-3.5 text-sm font-extrabold text-brand-dark hover:opacity-90">Create an SBA account</Link>
            <Link href="/login?next=%2Fpremium" className="rounded-full border border-white/50 px-7 py-3.5 text-sm font-bold text-white hover:bg-white/10">Already have an account? Log in</Link>
          </div>
          <p className="mt-5 text-xs text-blue-200">Payment checkout is being connected to the verified SBA enrollment flow. Do not send money outside the official SBA checkout.</p>
        </div>
      </section>

      <section className="bg-white px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-black text-slate-900">Frequently asked questions</h2>
          <div className="mt-5 divide-y divide-slate-200">
            <details className="py-4"><summary className="cursor-pointer font-bold">Which subjects are covered?</summary><p className="mt-2 text-sm leading-6 text-slate-600">English, Biology, Chemistry and Physics.</p></details>
            <details className="py-4"><summary className="cursor-pointer font-bold">How much is the monthly plan?</summary><p className="mt-2 text-sm leading-6 text-slate-600">The monthly plan is ₦2,000. Any other plan will be displayed when its price and duration are officially configured.</p></details>
            <details className="py-4"><summary className="cursor-pointer font-bold">Do I need an SBA account?</summary><p className="mt-2 text-sm leading-6 text-slate-600">Yes. Your account keeps your learning activity and programme access connected to you.</p></details>
            <details className="py-4"><summary className="cursor-pointer font-bold">What if I have a payment problem?</summary><p className="mt-2 text-sm leading-6 text-slate-600">Keep your Paystack transaction reference and contact SBA support if a verified payment does not reflect in your account.</p></details>
          </div>
        </div>
      </section>
    </main>
  );
}
