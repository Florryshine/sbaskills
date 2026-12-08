'use client';

import { useState, useEffect } from 'react';
import { createBrowserClient } from '@/lib/supabase';
import Link from 'next/link';

const EXAM_TYPES = ['JAMB', 'WAEC', 'NECO', 'POST_UTME'];

export default function KnowledgeAssetsPage() {
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // all, learning, advice, news
  const [examFilter, setExamFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [newChapterOpen, setNewChapterOpen] = useState(false);
  const [newNovelTitle, setNewNovelTitle] = useState('');
  const [newChapterReference, setNewChapterReference] = useState('');
  const [newChapterText, setNewChapterText] = useState('');
  const [creatingChapter, setCreatingChapter] = useState(false);
  const [chapterSchemaAvailable, setChapterSchemaAvailable] = useState(true);
  const supabase = createBrowserClient();

  useEffect(() => {
    loadAssets();
  }, [search, filter, examFilter]);

  const loadAssets = async () => {
    setLoading(true);
    const buildQuery = (includeChapterColumns) => {
      const fields = 'id,keyword,subject,topic_type,difficulty,key_concepts,sub_topics,estimated_duration_minutes,summary,exam_type,learning_objectives,prerequisite_ids,related_asset_ids,created_at'
        + (includeChapterColumns ? ',chapter_reference' : '');
      let query = supabase.from('knowledge_assets').select(fields).order('created_at', { ascending: false });
      if (search) query = query.ilike('keyword', `%${search}%`);
      if (filter !== 'all') query = query.eq('topic_type', filter);
      if (examFilter !== 'all') query = query.contains('exam_type', [examFilter]);
      return query;
    };

    let { data, error } = await buildQuery(true);
    if (error && /chapter_reference|column/i.test(error.message)) {
      // Keep the existing Knowledge Assets editor usable until the additive
      // chapter-source migration has been applied to this Supabase project.
      setChapterSchemaAvailable(false);
      ({ data, error } = await buildQuery(false));
    } else if (!error) {
      setChapterSchemaAvailable(true);
    }
    if (error) {
      console.error(error);
    } else {
      setAssets(data || []);
    }
    setLoading(false);
  };

  const [publishingId, setPublishingId] = useState(null);

  const createChapterAsset = async (event) => {
    event.preventDefault();
    if (!chapterSchemaAvailable) {
      alert('Apply the chapter-source migration before creating literature chapter assets.');
      return;
    }
    if (!newNovelTitle.trim() || !newChapterReference.trim() || !newChapterText.trim()) {
      alert('Novel title, chapter reference and original chapter text are required.');
      return;
    }
    setCreatingChapter(true);
    const keyword = `${newNovelTitle.trim()} — ${newChapterReference.trim()}`.slice(0, 200);
    const { error } = await supabase.from('knowledge_assets').insert({
      keyword,
      topic_type: 'learning',
      subject: 'Literature',
      summary: `Original prescribed-literature source for ${newChapterReference.trim()}.`,
      chapter_reference: newChapterReference.trim().slice(0, 120),
      chapter_text: newChapterText.trim(),
      source: 'manual_paste',
      status: 'draft',
    });
    setCreatingChapter(false);
    if (error) {
      alert(error.message);
      return;
    }
    setNewNovelTitle('');
    setNewChapterReference('');
    setNewChapterText('');
    setNewChapterOpen(false);
    setSearch('');
    setFilter('all');
    setExamFilter('all');
    const { data: refreshed, error: refreshError } = await supabase
      .from('knowledge_assets')
      .select('id,keyword,subject,topic_type,difficulty,key_concepts,sub_topics,estimated_duration_minutes,summary,exam_type,learning_objectives,prerequisite_ids,related_asset_ids,chapter_reference,created_at')
      .order('created_at', { ascending: false });
    if (!refreshError) setAssets(refreshed || []);
  };

  const publishToGames = async (id) => {
    setPublishingId(id);
    try {
      const res = await fetch('/api/admin/games/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ knowledgeAssetId: id }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Failed to publish to games');
        return;
      }
      window.open(`/games/${data.gameTopicId}`, '_blank');
    } catch (err) {
      alert(err.message);
    } finally {
      setPublishingId(null);
    }
  };

  const deleteAsset = async (id) => {
    if (!confirm('Delete this knowledge asset and all its generated content?')) return;
    const { error } = await supabase.from('knowledge_assets').delete().eq('id', id);
    if (error) alert(error.message);
    else loadAssets();
  };

  const startEdit = async (asset) => {
    let chapterSource = null;
    if (chapterSchemaAvailable) {
      const { data, error } = await supabase
        .from('knowledge_assets')
        .select('chapter_text,chapter_reference')
        .eq('id', asset.id)
        .maybeSingle();
      if (error) {
        setChapterSchemaAvailable(false);
        alert('The chapter-source migration is not applied yet. Existing Knowledge Asset editing will still work.');
      } else {
        chapterSource = data;
      }
    }
    setEditingId(asset.id);
    setEditDraft({
      learning_objectives: (asset.learning_objectives || []).join('\n'),
      exam_type: asset.exam_type || [],
      estimated_duration_minutes: asset.estimated_duration_minutes ?? '',
      prerequisite_ids: asset.prerequisite_ids || [],
      related_asset_ids: asset.related_asset_ids || [],
      chapter_reference: chapterSource?.chapter_reference || asset.chapter_reference || '',
      chapter_text: chapterSource?.chapter_text || '',
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft(null);
  };

  const toggleExamType = (code) => {
    setEditDraft((prev) => ({
      ...prev,
      exam_type: prev.exam_type.includes(code)
        ? prev.exam_type.filter((c) => c !== code)
        : [...prev.exam_type, code],
    }));
  };

  const toggleMultiSelect = (field, id) => {
    setEditDraft((prev) => ({
      ...prev,
      [field]: prev[field].includes(id) ? prev[field].filter((x) => x !== id) : [...prev[field], id],
    }));
  };

  const saveEdit = async (id) => {
    if (editDraft.chapter_text.trim() && !editDraft.chapter_reference.trim()) {
      alert('Add the chapter reference before saving the original chapter text.');
      return;
    }
    setSaving(true);
    const payload = {
      learning_objectives: editDraft.learning_objectives
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      exam_type: editDraft.exam_type,
      estimated_duration_minutes: editDraft.estimated_duration_minutes === '' ? null : Number(editDraft.estimated_duration_minutes),
      prerequisite_ids: editDraft.prerequisite_ids,
      related_asset_ids: editDraft.related_asset_ids,
      ...(chapterSchemaAvailable ? {
        chapter_reference: editDraft.chapter_reference.trim(),
        chapter_text: editDraft.chapter_text,
      } : {}),
    };
    const { error } = await supabase.from('knowledge_assets').update(payload).eq('id', id);
    setSaving(false);
    if (error) {
      alert(error.message);
      return;
    }
    setEditingId(null);
    setEditDraft(null);
    loadAssets();
  };

  const keywordById = (id) => assets.find((a) => a.id === id)?.keyword || id;

  return (
    <div className="p-6">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <h1 className="text-2xl font-bold text-brand-blue">🧠 Knowledge Assets</h1>
        <div className="flex flex-wrap gap-2">
          {chapterSchemaAvailable ? (
            <button
              type="button"
              onClick={() => setNewChapterOpen((open) => !open)}
              className="bg-emerald-600 text-white px-4 py-2 rounded-xl font-bold hover:opacity-90"
            >
              + Add Literature Chapter
            </button>
          ) : (
            <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              Apply chapter-source migration to enable literature input
            </span>
          )}
          <Link
            href="/admin/generate"
            className="bg-brand-yellow px-4 py-2 rounded-xl font-bold hover:opacity-90"
          >
            + Generate New
          </Link>
        </div>
      </div>

      {newChapterOpen && (
        <form onSubmit={createChapterAsset} className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
          <div>
            <h2 className="font-bold text-emerald-900">Create a chapter source</h2>
            <p className="text-xs text-emerald-800 mt-1">Create one Knowledge Asset per chapter. All literature video engines can use this source without changing their renderers.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm font-semibold text-gray-700">
              Novel title
              <input value={newNovelTitle} onChange={(e) => setNewNovelTitle(e.target.value)} maxLength={140} required className="mt-1 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2" placeholder="Wounds to Wings" />
            </label>
            <label className="text-sm font-semibold text-gray-700">
              Chapter reference
              <input value={newChapterReference} onChange={(e) => setNewChapterReference(e.target.value)} maxLength={120} required className="mt-1 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2" placeholder="Chapter 1" />
            </label>
          </div>
          <label className="block text-sm font-semibold text-gray-700">
            Original chapter text
            <textarea value={newChapterText} onChange={(e) => setNewChapterText(e.target.value)} rows={12} maxLength={24000} required className="mt-1 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm font-mono" placeholder="Paste the original chapter wording here..." />
          </label>
          <p className="text-xs text-emerald-800">Keep the exact source wording. Up to 24,000 characters are passed into the video engines. Split longer chapters into separate Knowledge Assets.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={creatingChapter || !newNovelTitle.trim() || !newChapterReference.trim() || !newChapterText.trim()} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              {creatingChapter ? 'Saving chapter…' : 'Save chapter source'}
            </button>
            <button type="button" onClick={() => setNewChapterOpen(false)} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-gray-700 border border-emerald-200">
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="flex gap-4 mb-6 flex-wrap">
        <input
          type="text"
          placeholder="Search by keyword..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] rounded-xl border border-slate-200 px-4 py-2"
        />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-4 py-2"
        >
          <option value="all">All Types</option>
          <option value="learning">Learning</option>
          <option value="advice">Advice</option>
          <option value="news">News</option>
        </select>
        <select
          value={examFilter}
          onChange={(e) => setExamFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-4 py-2"
        >
          <option value="all">All Exams</option>
          {EXAM_TYPES.map((code) => (
            <option key={code} value={code}>{code.replace('_', '-')}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="text-center py-8">Loading...</div>
      ) : assets.length === 0 ? (
        <div className="text-center py-8 text-gray-500">No knowledge assets found.</div>
      ) : (
        <div className="grid gap-4">
          {assets.map((asset) => (
            <div key={asset.id} className="bg-white rounded-2xl shadow-sm border p-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex-1">
                  <h3 className="font-bold text-lg">{asset.keyword}</h3>
                  <p className="text-sm text-gray-500">
                    Type: {asset.topic_type} • Difficulty: {asset.difficulty}/5 • Concepts: {asset.key_concepts?.length || 0}
                    {asset.sub_topics?.length > 0 && <> • Sub-topics: {asset.sub_topics.length}</>}
                    {asset.estimated_duration_minutes ? <> • ~{asset.estimated_duration_minutes} min</> : null}
                  </p>
                  <p className="text-sm text-gray-600 mt-1 line-clamp-2">{asset.summary}</p>
                  {asset.chapter_reference ? (
                    <span className="inline-flex mt-2 rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">
                      Original chapter source attached{asset.chapter_reference ? ` · ${asset.chapter_reference}` : ''}
                    </span>
                  ) : null}

                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {(asset.exam_type || []).map((code) => (
                      <span key={code} className="text-xs font-bold bg-brand-blue/10 text-brand-blue px-2 py-0.5 rounded-full">
                        {code.replace('_', '-')}
                      </span>
                    ))}
                    {(!asset.exam_type || asset.exam_type.length === 0) && (
                      <span className="text-xs text-gray-400 italic">No exam type set</span>
                    )}
                  </div>

                  {asset.learning_objectives?.length > 0 && (
                    <ul className="mt-2 text-xs text-gray-600 list-disc list-inside space-y-0.5">
                      {asset.learning_objectives.slice(0, 3).map((obj, i) => (
                        <li key={i}>{obj}</li>
                      ))}
                      {asset.learning_objectives.length > 3 && (
                        <li className="text-gray-400">+{asset.learning_objectives.length - 3} more</li>
                      )}
                    </ul>
                  )}

                  {(asset.prerequisite_ids?.length > 0 || asset.related_asset_ids?.length > 0) && (
                    <div className="mt-2 text-xs text-gray-500 space-y-0.5">
                      {asset.prerequisite_ids?.length > 0 && (
                        <p>Prerequisites: {asset.prerequisite_ids.map(keywordById).join(', ')}</p>
                      )}
                      {asset.related_asset_ids?.length > 0 && (
                        <p>Related: {asset.related_asset_ids.map(keywordById).join(', ')}</p>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button
                    onClick={() => (editingId === asset.id ? cancelEdit() : startEdit(asset))}
                    className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-sm font-bold hover:bg-gray-200"
                  >
                    {editingId === asset.id ? 'Close' : 'Edit'}
                  </button>
                  <Link
                    href={`/admin/generate?assetId=${asset.id}`}
                    className="bg-brand-blue text-white px-4 py-2 rounded-xl text-sm font-bold hover:opacity-90"
                  >
                    Generate Content
                  </Link>
                  <Link
                    href={`/admin/ka-package/${asset.id}`}
                    className="bg-emerald-100 text-emerald-800 px-4 py-2 rounded-xl text-sm font-bold hover:bg-emerald-200"
                  >
                    Content Package
                  </Link>
                  <button
                    onClick={() => publishToGames(asset.id)}
                    disabled={publishingId === asset.id}
                    className="bg-indigo-100 text-indigo-700 px-4 py-2 rounded-xl text-sm font-bold hover:bg-indigo-200 disabled:opacity-50"
                  >
                    {publishingId === asset.id ? 'Publishing…' : '🎮 Publish to Games'}
                  </button>
                  <button
                    onClick={() => deleteAsset(asset.id)}
                    className="bg-red-100 text-red-600 px-4 py-2 rounded-xl text-sm font-bold hover:bg-red-200"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {editingId === asset.id && editDraft && (
                <div className="mt-4 border-t pt-4 space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Exam Type</label>
                    <div className="flex gap-2 flex-wrap">
                      {EXAM_TYPES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleExamType(code)}
                          className={`text-xs font-bold px-3 py-1.5 rounded-full border ${
                            editDraft.exam_type.includes(code)
                              ? 'bg-brand-blue text-white border-brand-blue'
                              : 'bg-white text-gray-600 border-gray-200'
                          }`}
                        >
                          {code.replace('_', '-')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Estimated Duration (minutes)</label>
                    <input
                      type="number"
                      min="0"
                      value={editDraft.estimated_duration_minutes}
                      onChange={(e) => setEditDraft((prev) => ({ ...prev, estimated_duration_minutes: e.target.value }))}
                      className="rounded-xl border border-slate-200 px-4 py-2 w-40"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">
                      Learning Objectives (one per line)
                    </label>
                    <textarea
                      value={editDraft.learning_objectives}
                      onChange={(e) => setEditDraft((prev) => ({ ...prev, learning_objectives: e.target.value }))}
                      rows={4}
                      className="w-full rounded-xl border border-slate-200 px-4 py-2"
                      placeholder="Define isotopes.&#10;Differentiate isotopes from isobars."
                    />
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Prescribed literature chapter reference</label>
                      <input
                        value={editDraft.chapter_reference}
                        onChange={(e) => setEditDraft((prev) => ({ ...prev, chapter_reference: e.target.value }))}
                        maxLength={120}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm"
                        placeholder="e.g. Chapter 4 or Part Two, Chapter 3"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Original chapter text</label>
                      <textarea
                        value={editDraft.chapter_text}
                        onChange={(e) => setEditDraft((prev) => ({ ...prev, chapter_text: e.target.value }))}
                        rows={12}
                        maxLength={24000}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm font-mono"
                        placeholder="Paste the actual chapter text here. Video engines will use this as the source of truth for names, events, dialogue, sequence and examinable details."
                      />
                      <p className="text-xs text-gray-600">Keep the original wording. Use one Knowledge Asset per chapter (e.g. “Wounds to Wings — Chapter 1”). Generated summaries are not a substitute for the chapter source. Up to 24,000 characters are passed into the video engines. Split longer chapters into separate Knowledge Assets.</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Prerequisites</label>
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1">
                      {assets.filter((a) => a.id !== asset.id).map((a) => (
                        <label key={a.id} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={editDraft.prerequisite_ids.includes(a.id)}
                            onChange={() => toggleMultiSelect('prerequisite_ids', a.id)}
                          />
                          {a.keyword}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Related Topics</label>
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1">
                      {assets.filter((a) => a.id !== asset.id).map((a) => (
                        <label key={a.id} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={editDraft.related_asset_ids.includes(a.id)}
                            onChange={() => toggleMultiSelect('related_asset_ids', a.id)}
                          />
                          {a.keyword}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => saveEdit(asset.id)}
                      disabled={saving}
                      className="bg-brand-yellow px-4 py-2 rounded-xl font-bold hover:opacity-90 disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save'}
                    </button>
                    <button
                      onClick={cancelEdit}
                      className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl font-bold hover:bg-gray-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
