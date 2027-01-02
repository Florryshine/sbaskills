import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

// Server-side insert for the admin past-questions CSV upload.
//
// Why this exists: the upload page used to insert rows straight from the
// browser client, but the past_questions RLS policies only allow the service
// role to write — so uploads failed with a row-level-security error. Parsing
// stays in the browser (the quote-aware CSV parser is already good there);
// this route validates, dedupes and inserts with the service-role client.
//
// Dedupe rules:
//   * md5 question_hash (same convention as lib/syncQuizToPastQuestions.js)
//     — an existing row is UPDATED in place with any non-empty CSV values,
//     never duplicated.
//   * same normalised question text within the same subject — skipped and
//     reported, so the 420-duplicate problem can never grow from re-uploads.

const ALLOWED_EXAM_TYPES = new Set(['JAMB', 'WAEC', 'NECO', 'POST_UTME', 'GCE']);

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRow(raw) {
  const question = String(raw.question || '').trim();
  const correct = String(raw.correct_answer || '').trim().toLowerCase();
  const subject = String(raw.subject || '').trim();
  const examType = String(raw.exam_type || 'JAMB').trim().toUpperCase();

  const errors = [];
  if (!question) errors.push('missing question text');
  if (!['a', 'b', 'c', 'd'].includes(correct)) errors.push('correct_answer must be a, b, c or d');
  if (!subject) errors.push('missing subject');
  if (!ALLOWED_EXAM_TYPES.has(examType)) errors.push(`exam_type must be one of ${[...ALLOWED_EXAM_TYPES].join(', ')}`);

  const year = Number(raw.year);
  return {
    row: {
      subject,
      topic: String(raw.topic || '').trim() || null,
      year: Number.isInteger(year) && year > 1900 && year < 2100 ? year : null,
      exam_type: examType,
      question,
      option_a: String(raw.option_a || '').trim(),
      option_b: String(raw.option_b || '').trim(),
      option_c: String(raw.option_c || '').trim(),
      option_d: String(raw.option_d || '').trim(),
      correct_answer: correct,
      explanation: String(raw.explanation || '').trim() || null,
      question_hash: createHash('md5').update(question).digest('hex'),
      source_type: 'admin_csv_upload',
    },
    errors,
  };
}

export async function POST(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) return NextResponse.json({ error: 'No rows were provided.' }, { status: 400 });
  if (rows.length > 2000) return NextResponse.json({ error: 'Upload at most 2000 rows at a time.' }, { status: 400 });

  const supabase = createAdminClient();

  // Load existing hashes + normalised text keys for dedupe.
  const { data: existing, error: scanError } = await supabase
    .from('past_questions')
    .select('id, subject, question, question_hash, explanation, correct_answer, topic, year, option_a, option_b, option_c, option_d');
  if (scanError) {
    console.error('[admin/past-questions/upload] scan failed:', scanError);
    return NextResponse.json({ error: scanError.message }, { status: 500 });
  }

  const existingByHash = new Map((existing || []).filter((r) => r.question_hash).map((r) => [r.question_hash, r]));
  const existingTextKeys = new Set(
    (existing || []).map((r) => `${normalizeText(r.subject)}::${normalizeText(r.question)}`)
  );

  const inserted = [];
  const updated = [];
  const skippedDuplicates = [];
  const invalid = [];
  const seenInBatch = new Set();

  for (let i = 0; i < rows.length; i++) {
    const { row, errors } = normalizeRow(rows[i]);
    if (errors.length) {
      invalid.push({ row: i + 1, errors });
      continue;
    }
    const textKey = `${normalizeText(row.subject)}::${normalizeText(row.question)}`;
    if (seenInBatch.has(textKey)) {
      skippedDuplicates.push({ row: i + 1, question: row.question.slice(0, 100), reason: 'duplicate row within this file' });
      continue;
    }
    seenInBatch.add(textKey);

    const hashMatch = existingByHash.get(row.question_hash);
    if (hashMatch) {
      // Refresh in place — never blank out fields the CSV left empty.
      const updates = {};
      for (const field of ['topic', 'year', 'option_a', 'option_b', 'option_c', 'option_d', 'explanation', 'correct_answer']) {
        if (row[field] && row[field] !== hashMatch[field]) updates[field] = row[field];
      }
      if (Object.keys(updates).length) {
        const { error } = await supabase.from('past_questions').update(updates).eq('id', hashMatch.id);
        if (error) {
          invalid.push({ row: i + 1, errors: [error.message] });
        } else {
          updated.push(row.question.slice(0, 100));
        }
      } else {
        skippedDuplicates.push({ row: i + 1, question: row.question.slice(0, 100), reason: 'already in the bank (identical)' });
      }
      continue;
    }

    if (existingTextKeys.has(textKey)) {
      skippedDuplicates.push({ row: i + 1, question: row.question.slice(0, 100), reason: 'same question already exists in this subject' });
      continue;
    }

    inserted.push(row);
    existingTextKeys.add(textKey);
    if (row.question_hash) existingByHash.set(row.question_hash, row);
  }

  // Batch the inserts (Supabase caps request payloads; 500 keeps them safe).
  for (let i = 0; i < inserted.length; i += 500) {
    const { error } = await supabase.from('past_questions').insert(inserted.slice(i, i + 500));
    if (error) {
      console.error('[admin/past-questions/upload] insert failed:', error);
      return NextResponse.json({ error: `Insert failed after ${i} rows: ${error.message}` }, { status: 500 });
    }
  }

  return NextResponse.json({
    inserted: inserted.length,
    updated: updated.length,
    skipped_duplicates: skippedDuplicates.length,
    skipped_duplicate_examples: skippedDuplicates.slice(0, 10),
    invalid: invalid.length,
    invalid_examples: invalid.slice(0, 10),
  });
}
