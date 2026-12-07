'use client';
import { readApiResponse } from '@/lib/client/read-api-response';

import { useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase';

const CATEGORIES = [
  ['topic_of_the_day', 'Topic of the Day'],
  ['question_of_the_day', 'Question of the Day'],
  ['fact_of_the_day', 'Fact of the Day'],
  ['lesson_note', 'Lesson Notes'],
  ['quick_revision', 'Quick Revision'],
  ['exam_tips', 'Exam Tips'],
];

const TEMPLATES = [
  { id: 'classic', name: 'Classic Notebook', description: 'Ruled exercise-book paper and blue-ink handwriting.' },
  { id: 'premium', name: 'Premium Blue Notes', description: 'Cleaner paper, soft blue accents and spacious layout.' },
  { id: 'revision', name: 'Exam Revision Sheet', description: 'Compact revision layout for quick exam preparation.' },
];

const THEMES = [
  ['blue', 'Classic blue ink (original)'],
  ['auto', 'Auto colour by subject'],
  ['green', 'Green (Biology)'],
  ['orange', 'Orange (Physics, Social sciences)'],
  ['purple', 'Purple (Chemistry)'],
  ['teal', 'Teal (Mathematics)'],
  ['red', 'Red (English)'],
];

const PAGE_OPTIONS = [1, 3, 4, 5];
const MULTI_PAGE_MAX_NOTES = 3;
const CONTACT_KEY = 'sba-notebook-contact-v2';
const DEFAULT_CONTACT = 'Call/WhatsApp: 081380823008, 09053626207\nFollow @shiney for more | Visit shineybrainacademy.com.ng';
const IMAGE_MODES = [
  ['illustrated', 'Illustrated diagrams with labels (AI drawn) + mind maps, tables, flows'],
  ['diagrams', 'Mind maps, tables and flow diagrams only (free)'],
  ['photos', 'Everything above + web pictures'],
  ['off', 'No diagrams or pictures'],
];

export default function NotebookStudioPage() {
  const supabase = useMemo(() => createBrowserClient(), []);
  const [subjects, setSubjects] = useState([]);
  const [selected, setSelected] = useState([]);
  const [template, setTemplate] = useState('classic');
  const [imageCount, setImageCount] = useState(1);
  const [category, setCategory] = useState('lesson_note');
  const [pages, setPages] = useState(1);
  const [colorTheme, setColorTheme] = useState('blue');
  const [contactOn, setContactOn] = useState(true);
  const [contact, setContact] = useState(DEFAULT_CONTACT);
  const [imageMode, setImageMode] = useState('illustrated');
  const [loadingSubjects, setLoadingSubjects] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState('');
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    async function load() {
      const { data, error: loadError } = await supabase
        .from('knowledge_assets')
        .select('subject')
        .contains('exam_type', ['JAMB'])
        .not('subject', 'is', null)
        .order('subject');
      if (!alive) return;
      if (loadError) setError(loadError.message);
      const unique = [...new Set((data || []).map((row) => row.subject).filter(Boolean))].sort();
      setSubjects(unique);
      setLoadingSubjects(false);
    }
    load();
    return () => { alive = false; };
  }, [supabase]);

  // Remember the contact line between visits (this is an admin tool, so a browser-side setting is enough).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONTACT_KEY);
      if (saved) setContact(saved);
    } catch { /* storage unavailable: the field simply starts empty */ }
  }, []);

  const multiPage = pages > 1;

  const changePages = (next) => {
    setPages(next);
    if (next > 1) {
      if (imageCount > MULTI_PAGE_MAX_NOTES) setImageCount(1);
      if (category === 'all') setCategory('lesson_note');
    }
  };

  const toggleSubject = (subject) => setSelected((current) =>
    current.includes(subject) ? current.filter((item) => item !== subject) : [...current, subject]
  );

  const generate = async () => {
    if (!selected.length || generating) return;
    setGenerating(true);
    setError('');
    setBatch(null);
    const useContact = contactOn && contact.trim();
    try { if (useContact) window.localStorage.setItem(CONTACT_KEY, contact.trim()); } catch { /* ignore */ }
    setProgress(multiPage
      ? `Generating ${imageCount} ${category.replace(/_/g, ' ')} note(s) of ${pages} pages each. This can take a few minutes.`
      : `Generating ${imageCount === 30 ? 'the full 30-image batch' : `${imageCount} ${category.replace(/_/g, ' ')} image(s)`}. This may take a few minutes.`);
    try {
      const response = await fetch('/api/admin/notebook-studio/generate-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjects: selected, template, count: imageCount, category: imageCount === 30 ? 'all' : category, pages, colorTheme, imageMode, contact: useContact ? contact.trim() : '' }),
      });
      const data = await readApiResponse(response);
      if (!response.ok) throw new Error(data.error || 'Notebook generation failed.');
      setBatch(data);
      setProgress('');
      if (data.failures?.length) setError(`${data.failed} item(s) failed. Successful images have been saved and are available below.`);
    } catch (generationError) {
      setError(generationError.message);
      setProgress('');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-7">
        <header className="rounded-3xl bg-gradient-to-r from-blue-950 via-blue-800 to-sky-600 p-7 text-white shadow-lg">
          <p className="text-xs font-bold uppercase tracking-[.25em] text-sky-200">Shiney Brain Academy</p>
          <h1 className="mt-2 text-3xl font-black md:text-4xl">Notebook Studio</h1>
          <p className="mt-2 max-w-2xl text-sm text-blue-100">Turn JAMB Knowledge Assets into consistent, handwritten classroom content — ready for review and publishing.</p>
        </header>

        <section className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">1. Choose JAMB subjects</h2>
            <p className="mt-1 text-sm text-slate-500">The engine rotates through available Knowledge Assets across your selected subjects.</p>
            {loadingSubjects ? <p className="py-8 text-sm text-slate-500">Loading subjects…</p> : (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {subjects.map((subject) => (
                  <button key={subject} type="button" onClick={() => toggleSubject(subject)}
                    className={`rounded-xl border px-3 py-3 text-left text-sm font-semibold transition ${selected.includes(subject) ? 'border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-100' : 'border-slate-200 text-slate-700 hover:border-blue-300'}`}>
                    {selected.includes(subject) ? '✓ ' : ''}{subject}
                  </button>
                ))}
                {!subjects.length && <p className="col-span-full py-5 text-sm text-amber-700">No JAMB subjects with Knowledge Assets were found.</p>}
              </div>
            )}
            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
              <span className="text-sm text-slate-500">{selected.length} subject(s) selected</span>
              <button type="button" onClick={() => setSelected(subjects)} className="text-sm font-bold text-blue-700">Select all</button>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">2. Choose a visual template</h2>
              <div className="mt-4 space-y-3">
                {TEMPLATES.map((item) => (
                  <button key={item.id} type="button" onClick={() => setTemplate(item.id)}
                    className={`w-full rounded-xl border p-4 text-left ${template === item.id ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-100' : 'border-slate-200 hover:border-blue-300'}`}>
                    <span className="block font-bold text-slate-800">{item.name}</span>
                    <span className="mt-1 block text-xs text-slate-500">{item.description}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">3. Pages, colours, images and contact</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">Pages per note
                  <select value={pages} onChange={(event) => changePages(Number(event.target.value))} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                    {PAGE_OPTIONS.map((n) => <option key={n} value={n}>{n === 1 ? '1 page (original)' : `${n} pages`}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">Colour theme
                  <select value={colorTheme} onChange={(event) => setColorTheme(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                    {THEMES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>
              <label className="mt-4 block text-sm font-semibold text-slate-700">Images and diagrams
                <select value={imageMode} onChange={(event) => setImageMode(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  {IMAGE_MODES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              {imageMode === 'illustrated' && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Draws up to 6 labelled illustrations per run with a Gemini image model (a paid API call each, on a billing-enabled key). If it is not available the note still generates and you are told why. Always check the labels point at the right parts before approving.</p>}
              {imageMode === 'photos' && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Also adds web pictures from Wikimedia Commons, Pexels and Pixabay with a credit line. Check each picture matches the topic before you approve the post.</p>}
              <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" checked={contactOn} onChange={(event) => setContactOn(event.target.checked)} className="h-4 w-4" />
                Add contact banner at the bottom of every page
              </label>
              {contactOn && (
                <textarea value={contact} onChange={(event) => setContact(event.target.value)} rows={3} maxLength={240} placeholder="One banner line per row (max 3)"
                  className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm" />
              )}
              {multiPage && <div className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Multi-page notes are saved as a carousel in the Social Engine (one image per page). Each page uses storage, so start with 1 to {MULTI_PAGE_MAX_NOTES} notes per run.</div>}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">4. Generation plan</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">Number of images
                  <select value={imageCount} onChange={(event) => { const next = Number(event.target.value); setImageCount(next); if (next === 30) setCategory('all'); else if (category === 'all') setCategory('lesson_note'); }} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                    {multiPage
                      ? <><option value={1}>1 note</option><option value={2}>2 notes</option><option value={3}>3 notes</option></>
                      : <><option value={1}>1 image</option><option value={2}>2 images</option><option value={5}>5 images</option><option value={30}>Full batch — 30 images</option></>}
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">Content type
                  <select value={imageCount === 30 ? 'all' : category} onChange={(event) => setCategory(event.target.value)} disabled={imageCount === 30} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 disabled:bg-slate-100 disabled:text-slate-500">
                    {!multiPage && <option value="all">All six categories (batch)</option>}{CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{multiPage ? `Creates ${imageCount} ${category.replace(/_/g, ' ')} note(s), each ${pages} pages long (${imageCount * pages} images in total).` : imageCount === 30 ? 'Creates the original full batch: 5 posts in each of the 6 categories.' : `Creates exactly ${imageCount} ${category.replace(/_/g, ' ')} image(s). The full 30-image batch remains available.`}</div>
              <button type="button" disabled={!selected.length || generating || loadingSubjects} onClick={generate}
                className="mt-5 w-full rounded-xl bg-blue-700 px-5 py-3 font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                {generating ? `Generating ${imageCount} ${multiPage ? 'note(s)' : 'image(s)'}…` : multiPage ? `Generate ${imageCount} note(s) x ${pages} pages` : `Generate ${imageCount === 30 ? '30 notebook posts' : `${imageCount} notebook image(s)`}`}
              </button>
              {progress && <p className="mt-3 text-sm text-blue-700">{progress}</p>}
              {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            </div>
          </div>
        </section>

        {batch && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-xl font-black text-slate-900">Generation results</h2><p className="mt-1 text-sm text-slate-500">Batch {batch.batchId}</p></div>
              <div className="flex gap-4 text-sm"><span className="font-bold text-emerald-700">{batch.generated} saved</span><span className="font-bold text-red-600">{batch.failed} failed</span></div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-blue-50 p-4 text-sm text-blue-900"><span>These drafts are saved in the existing Social Engine. Review, edit, and approve them there before publishing.</span><a href="/admin/social-engine" className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800">Open Social Engine →</a></div>
            {batch.failures?.length > 0 && (
              <details className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">
                <summary className="cursor-pointer font-bold">Why {batch.failures.length} item(s) failed</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {batch.failures.map((failure, index) => (
                    <li key={`${failure.category}-${index}`}><span className="font-semibold">{String(failure.category || '').replace(/_/g, ' ')}{failure.topic ? ` · ${failure.topic}` : ''}:</span> {failure.error}</li>
                  ))}
                </ul>
              </details>
            )}
            {batch.warnings?.length > 0 && (
              <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-bold">Notes saved, with {batch.warnings.length} diagram notice(s):</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {batch.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </div>
            )}
            <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {batch.results.map((item) => (
                <article key={item.id} className="overflow-hidden rounded-xl border border-slate-200">
                  <a href={item.imageUrl} target="_blank" rel="noopener noreferrer" title="Open full-size image">
                    <img src={item.imageUrl} alt={item.title} loading="lazy" className="aspect-[3/4] w-full bg-slate-50 object-contain" />
                  </a>
                  <div className="p-3"><p className="font-bold text-slate-800">{item.title}</p><p className="mt-1 text-xs text-slate-500">{item.subject} · {item.topic}</p><p className="mt-1 text-xs font-semibold uppercase tracking-wide text-blue-700">{item.category.replace(/_/g, ' ')}{item.pageCount > 1 ? ` · ${item.pageCount} pages` : ''}</p>
                    {item.imageUrls?.length > 1 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {item.imageUrls.map((url, i) => (
                          <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="rounded-md bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100">Page {i + 1}</a>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
