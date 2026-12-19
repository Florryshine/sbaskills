'use client';

import { useCallback, useEffect, useState } from 'react';

function percent(value, total) {
  return total ? Math.round((value / total) * 100) : 0;
}

export default function JAMBReadinessPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/jamb-readiness', { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load question bank health.');
      setReport(payload);
    } catch (err) {
      setError(err.message || 'Could not load question bank health.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return <div className="space-y-6">
    <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
      <p className="text-xs font-bold uppercase tracking-widest text-brand-yellow">JAMB 2027 preparation</p>
      <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-brand-blue">Question Bank Readiness</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Check subject coverage, syllabus mapping, answer completeness and explanations before relying on the bank for mocks or student diagnosis.</p>
        </div>
        <button onClick={load} disabled={loading} className="rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50">{loading ? 'Refreshing…' : 'Refresh report'}</button>
      </div>
      {error && <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {report && <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[
          ['JAMB questions', report.total],
          ['Mapped to topics', report.mapped],
          ['Not mapped', report.unmapped],
          ['Missing answers', report.missing_answers],
          ['Missing explanations', report.missing_explanations],
        ].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-4"><p className="text-2xl font-black text-brand-blue">{value}</p><p className="mt-1 text-xs text-slate-500">{label}</p></div>)}
      </div>}
    </section>

    {loading && !report ? <div className="rounded-2xl border bg-white p-10 text-center text-slate-500">Inspecting the JAMB question bank…</div>
      : report && <>
        {report.english_questions === 0 && <section className="rounded-2xl border border-red-200 bg-red-50 p-5">
          <p className="font-extrabold text-red-800">Critical mock-exam gap: no Use of English questions found.</p>
          <p className="mt-1 text-sm text-red-700">The current bank cannot produce a complete JAMB mock. Do not label a science-only practice set as a full UTME mock while this required subject is missing.</p>
        </section>}
        <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="border-b p-5"><h2 className="text-lg font-extrabold text-brand-blue">Coverage by subject</h2><p className="mt-1 text-xs text-slate-500">Mapping and explanation percentages are calculated from the live JAMB past-question records.</p></div>
          <div className="overflow-x-auto"><table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Subject</th><th className="px-4 py-3">Questions</th><th className="px-4 py-3">Topic mapped</th><th className="px-4 py-3">Missing answers</th><th className="px-4 py-3">Missing explanations</th><th className="px-4 py-3">Year range</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {report.subjects.map(row => <tr key={row.subject}>
                <td className="px-4 py-4 font-bold text-slate-800">{row.subject}</td>
                <td className="px-4 py-4 font-bold">{row.total}</td>
                <td className="px-4 py-4"><p className="font-bold">{row.mapped}/{row.total} ({percent(row.mapped,row.total)}%)</p><div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-blue" style={{ width: percent(row.mapped,row.total) + '%' }} /></div></td>
                <td className={'px-4 py-4 font-bold ' + (row.missing_answers ? 'text-red-700' : 'text-green-700')}>{row.missing_answers}</td>
                <td className={'px-4 py-4 font-bold ' + (row.missing_explanations ? 'text-amber-700' : 'text-green-700')}>{row.missing_explanations} ({percent(row.missing_explanations,row.total)}%)</td>
                <td className="whitespace-nowrap px-4 py-4 text-slate-600">{row.earliest_year && row.latest_year ? row.earliest_year + '–' + row.latest_year : '—'}</td>
              </tr>)}
              {!report.subjects.length && <tr><td colSpan="6" className="px-4 py-10 text-center text-slate-500">No JAMB questions were found.</td></tr>}
            </tbody>
          </table></div>
        </section>
        <section className="rounded-2xl border bg-white p-5">
          <h2 className="font-extrabold text-brand-blue">What this means</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-600">
            <li>Questions without topic mapping can still be used in mixed practice, but they cannot reliably contribute to syllabus-level diagnosis.</li>
            <li>Questions without explanations can test recall, but they provide weaker learning value after a student gets an answer wrong.</li>
            <li>Missing or incorrect answer keys undermine both scores and mastery analytics. Verify them before bulk use.</li>
            <li>Use this report to prioritise question-bank cleanup before expanding the mock exam engine.</li>
          </ul>
        </section>
      </>}
  </div>;
}
