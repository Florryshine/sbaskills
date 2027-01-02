import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

// Admin question-bank quality tools.
//
// GET  — one scan of the JAMB (or given exam_type) bank producing:
//        * per-subject health rows (totals, missing answer/explanation/topic)
//        * duplicate detection by normalised question text
//        * a filtered, paginated question list for the review UI
// PATCH — safe single-question corrections (subject, topic, year, options,
//        correct answer, explanation). Never deletes, never touches
//        question_hash or the question text history silently.

const PAGE_SIZE = 25;

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function scanBank(supabase, examType) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data: batch, error } = await supabase
      .from('past_questions')
      .select(
        'id, subject, topic, year, exam_type, question, option_a, option_b, option_c, option_d, correct_answer, explanation, curriculum_topic_id, created_at'
      )
      .eq('exam_type', examType)
      .order('created_at', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(batch || []));
    if (!batch || batch.length < pageSize) break;
  }
  return rows;
}

export async function GET(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const examType = url.searchParams.get('exam_type') || 'JAMB';
  const subjectFilter = url.searchParams.get('subject') || '';
  const issueFilter = url.searchParams.get('issue') || '';
  const search = normalizeText(url.searchParams.get('q') || '');
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);

  try {
    const supabase = createAdminClient();
    const rows = await scanBank(supabase, examType);

    // Duplicate detection: same normalised text anywhere in the bank.
    const byText = new Map();
    for (const row of rows) {
      const key = normalizeText(row.question);
      if (!key) continue;
      if (!byText.has(key)) byText.set(key, []);
      byText.get(key).push(row.id);
    }
    const duplicateIds = new Set();
    const duplicateGroups = [];
    for (const [text, ids] of byText) {
      if (ids.length > 1) {
        ids.forEach((id) => duplicateIds.add(id));
        duplicateGroups.push({ text_preview: text.slice(0, 120), count: ids.length, ids });
      }
    }
    duplicateGroups.sort((a, b) => b.count - a.count);

    // Per-subject health summary.
    const subjectsMap = new Map();
    for (const row of rows) {
      const subject = String(row.subject || '').trim() || 'Unclassified';
      const entry =
        subjectsMap.get(subject) ||
        { subject, total: 0, missing_answer: 0, missing_explanation: 0, missing_topic: 0, duplicates: 0, mapped: 0 };
      entry.total++;
      if (!String(row.correct_answer || '').trim()) entry.missing_answer++;
      if (!String(row.explanation || '').trim()) entry.missing_explanation++;
      if (!String(row.topic || '').trim()) entry.missing_topic++;
      if (duplicateIds.has(row.id)) entry.duplicates++;
      if (row.curriculum_topic_id) entry.mapped++;
      subjectsMap.set(subject, entry);
    }
    const subjects = [...subjectsMap.values()].sort((a, b) => b.total - a.total);

    // Filtered list for the review UI.
    let filtered = rows;
    if (subjectFilter) filtered = filtered.filter((r) => String(r.subject || '').trim() === subjectFilter);
    if (issueFilter === 'missing_answer') filtered = filtered.filter((r) => !String(r.correct_answer || '').trim());
    else if (issueFilter === 'missing_explanation') filtered = filtered.filter((r) => !String(r.explanation || '').trim());
    else if (issueFilter === 'missing_topic') filtered = filtered.filter((r) => !String(r.topic || '').trim());
    else if (issueFilter === 'duplicate') filtered = filtered.filter((r) => duplicateIds.has(r.id));
    else if (issueFilter === 'unclassified') filtered = filtered.filter((r) => !String(r.subject || '').trim());
    if (search) filtered = filtered.filter((r) => normalizeText(r.question).includes(search));

    filtered.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

    return NextResponse.json({
      exam_type: examType,
      totals: {
        questions: rows.length,
        subjects: subjects.length,
        missing_answer: rows.filter((r) => !String(r.correct_answer || '').trim()).length,
        missing_explanation: rows.filter((r) => !String(r.explanation || '').trim()).length,
        missing_topic: rows.filter((r) => !String(r.topic || '').trim()).length,
        duplicates: duplicateIds.size,
        duplicate_groups: duplicateGroups.length,
        unmapped: rows.filter((r) => !r.curriculum_topic_id).length,
      },
      subjects,
      duplicate_groups: duplicateGroups.slice(0, 50),
      questions: pageRows,
      page: safePage,
      total_pages: totalPages,
      filtered_count: filtered.length,
      generated_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[admin/past-questions] scan failed:', error);
    return NextResponse.json({ error: error.message || 'Could not scan the question bank.' }, { status: 500 });
  }
}

const EDITABLE_FIELDS = [
  'subject',
  'topic',
  'year',
  'question',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'explanation',
];

export async function PATCH(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ error: 'Missing question id.' }, { status: 400 });

  const updates = {};
  for (const field of EDITABLE_FIELDS) {
    if (body[field] !== undefined) {
      if (field === 'year') {
        const year = Number(body.year);
        updates.year = Number.isInteger(year) && year > 1900 && year < 2100 ? year : null;
      } else {
        updates[field] = String(body[field]).trim();
      }
    }
  }
  if (body.correct_answer !== undefined) {
    const letter = String(body.correct_answer || '').trim().toLowerCase();
    if (!['a', 'b', 'c', 'd'].includes(letter)) {
      return NextResponse.json({ error: 'correct_answer must be a, b, c or d.' }, { status: 400 });
    }
    updates.correct_answer = letter;
  }
  if (!Object.keys(updates).length) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('past_questions')
      .update(updates)
      .eq('id', id)
      .select('id, subject, topic, year, question, correct_answer, explanation')
      .single();
    if (error) throw error;
    return NextResponse.json({ question: data });
  } catch (error) {
    console.error('[admin/past-questions] update failed:', error);
    return NextResponse.json({ error: error.message || 'Could not update the question.' }, { status: 500 });
  }
}
