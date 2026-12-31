'use client';

// Admin: create and manage JAMB mock exams.
//
// A mock = subject combination + optional duration. Questions are drawn live
// from the bank for each student at sitting time, so creating a mock never
// requires copying questions. Publishing makes it appear at /jamb/mock.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { JAMB_SUBJECTS, PRESET_COMBINATIONS, isEnglish } from '@/lib/jamb-exam';

export default function AdminJambMocksPage() {
  const [mocks, setMocks] = useState([]);
  const [pendingMigration, setPendingMigration] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [subjects, setSubjects] = useState(['English', 'Biology', 'Chemistry', 'Physics']);
  const [duration, setDuration] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/jamb-mocks', { cache: 'no-store' });
      const data = await res.json();
      if (data.pendingMigration) {
        setPendingMigration(true);
        setMocks([]);
      } else if (data.error) {
        setError(data.error);
      } else {
        setPendingMigration(false);
        setMocks(data.mocks || []);
        setError('');
      }
    } catch {
      setError('Could not load mocks. Please refresh.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleSubject = (subjectName) => {
    if (isEnglish(subjectName)) return;
    setSubjects((prev) => {
      if (prev.includes(subjectName)) return prev.filter((s) => s !== subjectName);
      const others = prev.filter((s) => !isEnglish(s));
      if (others.length >= 3) return prev;
      return ['English', ...others, subjectName];
    });
  };

  const create = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/admin/jamb-mocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          subjects,
          duration_minutes: duration ? Number(duration) : null,
          is_published: publishNow,
        }),
      });
      const data = await res.json();
      if (data.error || data.pendingMigration) {
        setError(data.error || data.message || 'Could not create the mock.');
        if (data.pendingMigration) setPendingMigration(true);
      } else {
        setMessage(`✅ "${data.mock.name}" created${publishNow ? ' and published' : ' as a draft'}.`);
        setName('');
        setDescription('');
        setDuration('');
        load();
      }
    } catch {
      setError('Could not create the mock. Please try again.');
    }
    setSaving(false);
  };

  const togglePublish = async (mock) => {
    const res = await fetch('/api/admin/jamb-mocks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: mock.id, is_published: !mock.is_published }),
    });
    const data = await res.json();
    if (data.error) setError(data.error);
    else load();
  };

  const remove = async (mock) => {
    if (!window.confirm(`Delete "${mock.name}"? Students will no longer see it.`)) return;
    const res = await fetch(`/api/admin/jamb-mocks?id=${mock.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.error) setError(data.error);
    else load();
  };

  const applyPreset = (preset) => {
    setSubjects(preset.subjects);
    if (!name) setName(preset.label);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-100">
        <Link href="/admin/dashboard" className="text-sm text-brand-blue underline">
          ← Back to Admin
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-brand-blue">🧪 JAMB Mock Exams</h1>
        <p className="mt-1 text-sm text-gray-500">
          Create mock examinations for Science, Arts and Social Science combinations. Each sitting draws fresh questions
          from the past-question bank — no question copying, no stale papers.
        </p>
      </section>

      {pendingMigration && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900">
          <p className="font-extrabold">⏳ One database step is pending</p>
          <p className="mt-1">
            The mock table is created by{' '}
            <code className="rounded bg-amber-100 px-1">supabase/migrations/20261231120000_jamb_cbt_and_mocks.sql</code>.
            Run it in the Supabase SQL editor (or <code className="rounded bg-amber-100 px-1">supabase db push</code>) and
            reload this page. Everything else about the mock system already works: preset mocks are live for students at{' '}
            <Link href="/jamb/mock" className="underline font-bold">
              /jamb/mock
            </Link>
            .
          </p>
        </section>
      )}

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {message && <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">{message}</div>}

      {/* Create form */}
      <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-100">
        <h2 className="text-lg font-extrabold text-slate-800">Create a mock exam</h2>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-bold text-slate-500">Mock name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. SBA Mock 2 — Science (January)"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-500">Description (optional)</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder="Shown to students on the mock page"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-500">
                Duration in minutes (leave blank for UTME pace: 40 seconds per question)
              </span>
              <input
                value={duration}
                onChange={(e) => setDuration(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="120"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
              <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
              Publish immediately
            </label>
          </div>

          <div>
            <p className="text-xs font-bold text-slate-500">
              Subjects — English is compulsory, plus up to three others
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {JAMB_SUBJECTS.map((subject) => {
                const isSelected = subjects.includes(subject.name);
                const locked = isEnglish(subject.name);
                return (
                  <button
                    key={subject.name}
                    type="button"
                    onClick={() => toggleSubject(subject.name)}
                    disabled={locked}
                    className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                      locked || isSelected
                        ? 'bg-brand-blue text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {subject.name}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-xs font-bold text-slate-500">Quick presets</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {PRESET_COMBINATIONS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-brand-blue"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          onClick={create}
          disabled={saving || !name || pendingMigration}
          className="mt-5 rounded-full bg-brand-yellow px-6 py-2.5 font-bold text-brand-dark disabled:opacity-50"
        >
          {saving ? 'Creating…' : 'Create mock'}
        </button>
      </section>

      {/* Existing mocks */}
      <section className="rounded-2xl bg-white p-6 shadow-sm border border-slate-100">
        <h2 className="text-lg font-extrabold text-slate-800">Existing mocks</h2>
        {loading ? (
          <p className="mt-3 text-sm text-slate-500">Loading…</p>
        ) : mocks.length === 0 && !pendingMigration ? (
          <p className="mt-3 text-sm text-slate-500">No mocks yet — create the first one above.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {mocks.map((mock) => (
              <div key={mock.id} className="flex flex-col gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-extrabold text-slate-800">
                    {mock.name}{' '}
                    <span
                      className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                        mock.is_published ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {mock.is_published ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {(mock.subjects || []).join(' • ')}
                    {mock.duration_minutes ? ` · ${mock.duration_minutes} min` : ' · UTME pace (40s/question)'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Link
                    href={`/jamb/cbt?mode=mock&mockId=${mock.id}`}
                    className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-brand-blue"
                  >
                    Preview
                  </Link>
                  <button
                    onClick={() => togglePublish(mock)}
                    className="rounded-full bg-brand-blue px-4 py-2 text-xs font-bold text-white"
                  >
                    {mock.is_published ? 'Unpublish' : 'Publish'}
                  </button>
                  <button
                    onClick={() => remove(mock)}
                    className="rounded-full border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-600"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
