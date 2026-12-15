import Link from 'next/link';

export const metadata = {
  title: 'Business Verification',
  description: 'View Shiney Brain Academy business identity and registration information, including its CAC and SMEDAN certificates.',
  alternates: { canonical: 'https://shineybrainacademy.com.ng/verification' },
  openGraph: {
    title: 'Business Verification | Shiney Brain Academy',
    description: 'Our business identity, registration details and official certificates.',
    url: 'https://shineybrainacademy.com.ng/verification',
    type: 'website',
  },
};

function CertificatePanel({ title, subtitle, expectedFile }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <p className="text-xs font-bold uppercase tracking-widest text-blue-700">{title}</p>
        <h3 className="mt-1 text-lg font-extrabold text-slate-900">{subtitle}</h3>
      </div>
      <div className="flex min-h-64 flex-col items-center justify-center bg-slate-50 px-6 py-10 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-2xl" aria-hidden="true">📄</div>
        <p className="mt-4 font-semibold text-slate-800">Certificate image will appear here</p>
        <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
          Upload the certificate image to the public/verification folder using the filename
          <span className="mx-1 rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs text-slate-700">{expectedFile}</span>
          and this panel can display it.
        </p>
      </div>
    </section>
  );
}

export default function BusinessVerificationPage() {
  return (
    <main className="min-h-screen bg-slate-50">
      <header className="bg-brand-blue text-white">
        <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
          <Link href="/" className="text-sm font-semibold text-blue-100 hover:text-white">← Shiney Brain Academy</Link>
          <p className="mt-8 text-sm font-bold uppercase tracking-[0.2em] text-brand-yellow">Trust & Transparency</p>
          <h1 className="mt-3 text-4xl font-extrabold sm:text-5xl">Business Verification</h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-blue-100">
            We believe families and learners should know the organisation behind the learning platform.
            This page provides our business identity and official registration information.
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-10 px-4 py-12 sm:px-6 lg:px-8">
        <section className="rounded-3xl border border-blue-100 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-blue-700">Public brand</p>
              <h2 className="mt-2 text-2xl font-extrabold text-slate-900">Shiney Brain Academy</h2>
              <p className="mt-2 max-w-2xl leading-7 text-slate-600">
                An education and learning brand serving students through examination preparation,
                learning resources and skills development.
              </p>
            </div>
            <span className="rounded-full bg-green-50 px-4 py-2 text-sm font-bold text-green-800">Nigerian business</span>
          </div>
          <div className="mt-8 grid gap-4 border-t border-slate-100 pt-6 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Registered legal name (CAC)</p>
              <p className="mt-1 font-bold text-slate-900">SHINEY BRAIN SUCCESS SYSTEM BY FLORRY</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">CAC registration number</p>
              <p className="mt-1 text-xl font-extrabold text-blue-800">9561372</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Registration type</p>
              <p className="mt-1 font-semibold text-slate-900">Business Name</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Date registered</p>
              <p className="mt-1 font-semibold text-slate-900">20 May 2026</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Registered business activity</p>
              <p className="mt-1 font-semibold text-slate-900">Education & Training</p>
            </div>
          </div>
          <p className="mt-6 rounded-xl bg-blue-50 p-4 text-sm leading-6 text-blue-900">
            Shiney Brain Academy is the public-facing brand. The CAC registration is held under
            the legal business name shown above.
          </p>
        </section>

        <section>
          <div className="mb-5">
            <p className="text-xs font-bold uppercase tracking-widest text-blue-700">Official documents</p>
            <h2 className="mt-2 text-2xl font-extrabold text-slate-900">Our registration certificates</h2>
            <p className="mt-2 leading-7 text-slate-600">
              The certificates are provided for visitors who want to review our registration details.
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <CertificatePanel
              title="Corporate Affairs Commission"
              subtitle="CAC Business Name Certificate"
              expectedFile="cac-certificate.jpg"
            />
            <CertificatePanel
              title="Small and Medium Enterprises Development Agency of Nigeria"
              subtitle="SMEDAN Certificate"
              expectedFile="smedan-certificate.jpg"
            />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-xl font-extrabold text-slate-900">Independent verification</h2>
          <p className="mt-2 leading-7 text-slate-600">
            You can independently check business-name registration details through the
            Corporate Affairs Commission public search portal.
          </p>
          <a
            href="https://search.cac.gov.ng/"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center rounded-full bg-brand-blue px-6 py-3 text-sm font-bold text-white transition hover:opacity-90"
          >
            Visit CAC Public Search ↗
          </a>
        </section>

        <section className="rounded-2xl bg-slate-100 p-6 text-sm leading-7 text-slate-600">
          <p className="font-bold text-slate-800">A note on our status</p>
          <p className="mt-2">
            CAC and SMEDAN documentation identifies our business and its registration records.
            These registrations should not be interpreted as JAMB accreditation, examination-centre
            approval, or endorsement by any examination body or government agency.
          </p>
          <p className="mt-3">
            For questions about our services or business details, please use our
            <Link href="/contact" className="ml-1 font-semibold text-blue-700 underline">official contact page</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
