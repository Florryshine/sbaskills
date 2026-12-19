import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  try {
    const supabase = createAdminClient();
    const data = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: batch, error } = await supabase
        .from('past_questions')
        .select('subject, curriculum_topic_id, correct_answer, explanation, year')
        .eq('exam_type', 'JAMB')
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      data.push(...(batch || []));
      if (!batch || batch.length < pageSize) break;
    }

    const bySubject = new Map();
    for (const row of data) {
      const subject = String(row.subject || 'Unclassified').trim() || 'Unclassified';
      const current = bySubject.get(subject) || {
        subject,
        total: 0,
        mapped: 0,
        missing_answers: 0,
        missing_explanations: 0,
        earliest_year: null,
        latest_year: null,
      };
      current.total++;
      if (row.curriculum_topic_id) current.mapped++;
      if (!String(row.correct_answer || '').trim()) current.missing_answers++;
      if (!String(row.explanation || '').trim()) current.missing_explanations++;
      const year = Number(row.year);
      if (Number.isInteger(year) && year > 1900 && year < 2100) {
        current.earliest_year = current.earliest_year === null ? year : Math.min(current.earliest_year, year);
        current.latest_year = current.latest_year === null ? year : Math.max(current.latest_year, year);
      }
      bySubject.set(subject, current);
    }

    const subjects = [...bySubject.values()].sort((a, b) => b.total - a.total);
    const total = data.length;
    const mapped = subjects.reduce((sum, row) => sum + row.mapped, 0);
    const missingAnswers = subjects.reduce((sum, row) => sum + row.missing_answers, 0);
    const missingExplanations = subjects.reduce((sum, row) => sum + row.missing_explanations, 0);
    const english = subjects.find(row => /^(use of )?english( language)?$/i.test(row.subject));

    return NextResponse.json({
      total,
      mapped,
      unmapped: total - mapped,
      missing_answers: missingAnswers,
      missing_explanations: missingExplanations,
      english_questions: english?.total || 0,
      subjects,
      generated_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[admin/jamb-readiness] Failed:', error);
    return NextResponse.json({ error: error.message || 'Could not inspect the JAMB question bank.' }, { status: 500 });
  }
}
