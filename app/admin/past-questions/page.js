'use client';

// Admin: JAMB question bank quality dashboard.
//
// Surfaces exactly the problems that hurt students and lets admins fix them
// in place — questions without answers, without explanations, without topic
// labels, duplicates, and unclassified subject rows. Nothing is ever deleted
// silently; the only write action is a reviewed, per-question edit.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

const ISSUE_OPTIONS = [
  { value: '', label: 'All questions' },
  { value: 'missing_answer', label: '⚠ Missing correct answer' },
  { value: 'missing_explanation', label: '⚠ Missing explanation' },
  { value: 'missing_topic', label: '⚠ Missing topic' },
  { value: 'duplicate', label: '⧉ Duplicates' },
  { value: 'unclassified', label: '⚠ No subject' },
];

export default function AdminPastQuestionsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subject, setSubject] = useState('');
  const [issue, setIssue] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // question being edited
  const [editForm, setEditForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (subject) params.set('subject', subject);
      if (issue) params.set('issue', issue);
      if (search) params.set('q', search);
      params.set('page', String(page));
      const res = await fetch(`/api/admin/past-questions?${params.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.error) setError(json.error);
      else setData(json);
    } catch {
      setError('Could not load the question bank. Please refresh.');
    }
    setLoading(false);
  }, [subject, issue, search, page]);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = (question) => {
    setEditing(question.id);
    setNotice('');
    setEditForm({
      subject: question.subject || '',
      topic: question.topic || '',
      year: question.year || '',
      correct_answer: (question.correct_answer || '').toLowerCase(),
      explanation: question.explanation || '',
      question: question.question || '',
      option_a: question.option_a || '',
      option_b: question.option_b || '',
      option_c: question.option_c || '',
      option_d: question.option_d || '',
    });
  };

  const saveEdit = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/past-questions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editing, ...editForm }),
      });
      const json = await res.json();
      if (json.error) {
        setError(json.error);
      } else {
        setNotice('✅ Question updated.');
        setEditing(null);
        load();
      }
    } catch {
      setError('Could not save the question. Please try again.');
    }
    setSaving(false);
  };

  const totals = data?.totals;
  const isDuplicate = (q) => Boolean(issue === 'duplicate');

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-100">
        <Link href="/admin/dashboard" className="text-sm text-brand-blue underline">
          ← Back to Admin
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-brand-blue">📚 Question Bank Quality</h1>
        <p className="mt-1 text-sm text-gray-500">
          Find and fix the questions that hurt students: missing answers, missing explanations, missing topics,
          duplicates and wrong subjects.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <Link href="/admin/past-questions/upload" className="rounded-full bg-brand-yellow px-4 py-2 text-xs font-extrabold text-brand-dark">
            📤 Upload questions (CSV)
          </Link>
          <Link href="/admin/jamb-readiness" className="rounded-full border border-slate-200 px-4 py-2 text-xs font-extrabold text-brand-blue">
            JAMB bank readiness
          </Link>
        </div>
      </section>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {notice && <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">{notice}</div>}

      {/* Health cards */}
      {totals && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Total questions', totals.questions, 'text-brand-blue'],
            ['Missing answers', totals.missing_answer, totals.missing_answer ? 'text-red-600' : 'text-slate-500'],
            ['Missing explanations', totals.missing_explanation, totals.missing_explanation ? 'text-amber-600' : 'text-slate-500'],
            ['Missing topics', totals.missing_topic, totals.missing_topic ? 'text-amber-600' : 'text-slate-500'],
            ['Duplicate questions', totals.duplicates, totals.duplicates ? 'text-red-600' : 'text-slate-500'],
            ['Not syllabus-mapped', totals.unmapped, 'text-slate-500'],
          ].map(([label, value, color]) => (
            <div key={label} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className={`text-2xl font-black ${color}`}>{typeof value === 'number' ? value.toLocaleString() : value}</p>
              <p className="mt-1 text-xs font-bold text-slate-500">{label}</p>
            </div>
          ))}
        </section>
      )}

      {/* Per-subject health */}
      {data?.subjects && (
        <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-100">
          <h2 className="text-lg font-extrabold text-slate-800">Subjects ({data.subjects.length})</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-slate-400">
                  <th className="py-2 pr-4">Subject</th>
                  <th className="py-2 pr-4">Total</th>
                  <th className="py-2 pr-4">No answer</th>
                  <th className="py-2 pr-4">No explanation</th>
                  <th className="py-2 pr-4">No topic</th>
                  <th className="py-2 pr-4">Duplicates</th>
                </tr>
              </thead>
              <tbody>
                {data.subjects.map((s) => (
                  <tr key={s.subject} className="border-b border-slate-50">
                    <td className="py-2 pr-4 font-bold text-slate-700">
                      <button onClick={() => { setSubject(s.subject === 'Unclassified' ? '' : s.subject); setPage(1); }} className="underline decoration-slate-300 hover:text-brand-blue">
                        {s.subject}
                      </button>
                    </td>
                    <td className="py-2 pr-4">{s.total}</td>
                    <td className={`py-2 pr-4 ${s.missing_answer ? 'font-bold text-red-600' : 'text-slate-400'}`}>{s.missing_answer}</td>
                    <td className={`py-2 pr-4 ${s.missing_explanation ? 'font-bold text-amber-600' : 'text-slate-400'}`}>{s.missing_explanation}</td>
                    <td className={`py-2 pr-4 ${s.missing_topic ? 'font-bold text-amber-600' : 'text-slate-400'}`}>{s.missing_topic}</td>
                    <td className={`py-2 pr-4 ${s.duplicates ? 'font-bold text-red-600' : 'text-slate-400'}`}>{s.duplicates}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Filters + list */}
      <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-100">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs font-bold text-slate-500">Subject</span>
            <select
              value={subject}
              onChange={(e) => { setSubject(e.target.value); setPage(1); }}
              className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">All subjects</option>
              {(data?.subjects || []).map((s) => (
                <option key={s.subject} value={s.subject === 'Unclassified' ? '' : s.subject}>
                  {s.subject} ({s.total})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-bold text-slate-500">Issue</span>
            <select
              value={issue}
              onChange={(e) => { setIssue(e.target.value); setPage(1); }}
              className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {ISSUE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block flex-1 min-w-[200px]">
            <span className="text-xs font-bold text-slate-500">Search question text</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); load(); } }}
              placeholder="Type and press Enter"
              className="mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <button onClick={() => { setPage(1); load(); }} className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-extrabold text-white">
            Apply
          </button>
        </div>

        <p className="mt-4 text-xs font-bold text-slate-400">
          {loading ? 'Loading…' : `${(data?.filtered_count || 0).toLocaleString()} questions match — page ${data?.page || 1} of ${data?.total_pages || 1}`}
        </p>

        <div className="mt-3 space-y-3">
          {(data?.questions || []).map((q) => (
            <article key={q.id} className={`rounded-2xl border p-4 ${editing === q.id ? 'border-brand-blue bg-blue-50/40' : 'border-slate-100 bg-slate-50'}`}>
              {editing !== q.id ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 font-extrabold text-blue-800">{q.subject || 'No subject'}</span>
                    {q.topic ? (
                      <span className="rounded-full bg-purple-100 px-2 py-0.5 font-bold text-purple-700">{q.topic}</span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-700">no topic</span>
                    )}
                    {q.year ? (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 font-bold text-slate-600">{q.year}</span>
                    ) : null}
                    {!q.correct_answer && <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700">no answer</span>}
                    {!q.explanation && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-700">no explanation</span>}
                    {isDuplicate(q) && <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700">duplicate</span>}
                  </div>
                  <p className="mt-2 font-bold text-slate-800">{q.question}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    A. {q.option_a} · B. {q.option_b} · C. {q.option_c} · D. {q.option_d} · Answer:{' '}
                    <strong>{(q.correct_answer || '—').toUpperCase()}</strong>
                  </p>
                  <button onClick={() => startEdit(q)} className="mt-2 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-extrabold text-brand-blue">
                    ✏️ Fix this question
                  </button>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <label className="block sm:col-span-1">
                      <span className="text-xs font-bold text-slate-500">Subject</span>
                      <input value={editForm.subject} onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-bold text-slate-500">Topic</span>
                      <input value={editForm.topic} onChange={(e) => setEditForm({ ...editForm, topic: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                    </label>
                    <label className="block">
                      <span className="text-xs font-bold text-slate-500">Year</span>
                      <input value={editForm.year} onChange={(e) => setEditForm({ ...editForm, year: e.target.value.replace(/[^0-9]/g, '') })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-xs font-bold text-slate-500">Question text</span>
                    <textarea value={editForm.question} onChange={(e) => setEditForm({ ...editForm, question: e.target.value })} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {['option_a', 'option_b', 'option_c', 'option_d'].map((field, i) => (
                      <label key={field} className="block">
                        <span className="text-xs font-bold text-slate-500">Option {String.fromCharCode(65 + i)}</span>
                        <input value={editForm[field]} onChange={(e) => setEditForm({ ...editForm, [field]: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                      </label>
                    ))}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <label className="block">
                      <span className="text-xs font-bold text-slate-500">Correct answer</span>
                      <select value={editForm.correct_answer} onChange={(e) => setEditForm({ ...editForm, correct_answer: e.target.value })} className="mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm">
                        <option value="">— not set —</option>
                        <option value="a">A</option>
                        <option value="b">B</option>
                        <option value="c">C</option>
                        <option value="d">D</option>
                      </select>
                    </label>
                    <label className="block sm:col-span-3">
                      <span className="text-xs font-bold text-slate-500">Explanation (shown to students after every exam)</span>
                      <textarea value={editForm.explanation} onChange={(e) => setEditForm({ ...editForm, explanation: e.target.value })} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={saveEdit} disabled={saving} className="rounded-full bg-brand-yellow px-5 py-2 text-sm font-extrabold text-brand-dark disabled:opacity-50">
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                    <button onClick={() => setEditing(null)} className="rounded-full border border-slate-200 bg-white px-5 py-2 text-sm font-bold text-slate-600">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))}
          {!loading && !(data?.questions || []).length && (
            <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
              No questions match these filters. 🎉
            </p>
          )}
        </div>

        {(data?.total_pages || 1) > 1 && (
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={(data?.page || 1) <= 1}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 disabled:opacity-40"
            >
              ← Previous
            </button>
            <span className="text-sm font-bold text-slate-500">
              Page {data.page} of {data.total_pages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
              disabled={(data?.page || 1) >= (data?.total_pages || 1)}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 disabled:opacity-40"
            >
              Next →
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
