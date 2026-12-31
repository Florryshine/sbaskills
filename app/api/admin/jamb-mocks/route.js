import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { validateCombination } from '@/lib/jamb-exam';

export const dynamic = 'force-dynamic';

// Admin CRUD for JAMB mock exams (jamb_mock_exams, migration 20261231120000).
// Uses the service-role client: past_questions-style write restrictions mean
// the browser client could never manage these rows directly.

const MIGRATION_PENDING = {
  pendingMigration: true,
  message:
    'The jamb_mock_exams table has not been created yet. Apply supabase/migrations/20261231120000_jamb_cbt_and_mocks.sql (SQL editor or supabase db push), then reload this page.',
};

function isMissingTable(error) {
  return /PGRST205|Could not find the table|does not exist/i.test(error?.message || '');
}

function slugify(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return base || 'mock';
}

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('jamb_mock_exams')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    if (isMissingTable(error)) return NextResponse.json(MIGRATION_PENDING, { status: 200 });
    console.error('[admin/jamb-mocks] list failed:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mocks: data || [] });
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

  const name = String(body.name || '').trim();
  const subjects = Array.isArray(body.subjects) ? body.subjects.map((s) => String(s).trim()).filter(Boolean) : [];
  const validation = validateCombination(subjects);
  if (!name || name.length < 3) {
    return NextResponse.json({ error: 'Give the mock a clear name (at least 3 characters).' }, { status: 400 });
  }
  if (!validation.ok) {
    return NextResponse.json({ error: validation.issues.join(' ') }, { status: 400 });
  }

  const supabase = createAdminClient();

  // English first, like the real paper.
  const orderedSubjects = [
    ...subjects.filter((s) => /^english/i.test(s)),
    ...subjects.filter((s) => !/^english/i.test(s)),
  ];
  const duration = Number(body.duration_minutes) || null;

  const { data, error } = await supabase
    .from('jamb_mock_exams')
    .insert({
      slug: `${slugify(name)}-${Date.now().toString(36)}`,
      name,
      description: String(body.description || '').trim() || null,
      subjects: orderedSubjects,
      duration_minutes: duration && duration >= 5 && duration <= 300 ? duration : null,
      is_published: Boolean(body.is_published),
      created_by: auth.user?.id || null,
    })
    .select()
    .single();

  if (error) {
    if (isMissingTable(error)) return NextResponse.json(MIGRATION_PENDING, { status: 200 });
    console.error('[admin/jamb-mocks] create failed:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mock: data });
}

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
  if (!id) return NextResponse.json({ error: 'Missing mock id.' }, { status: 400 });

  const updates = {};
  if (typeof body.name === 'string' && body.name.trim().length >= 3) updates.name = body.name.trim();
  if (typeof body.description === 'string') updates.description = body.description.trim() || null;
  if (typeof body.is_published === 'boolean') updates.is_published = body.is_published;
  if (body.duration_minutes !== undefined) {
    const duration = Number(body.duration_minutes) || null;
    updates.duration_minutes = duration && duration >= 5 && duration <= 300 ? duration : null;
  }
  if (Array.isArray(body.subjects)) {
    const subjects = body.subjects.map((s) => String(s).trim()).filter(Boolean);
    const validation = validateCombination(subjects);
    if (!validation.ok) return NextResponse.json({ error: validation.issues.join(' ') }, { status: 400 });
    updates.subjects = [
      ...subjects.filter((s) => /^english/i.test(s)),
      ...subjects.filter((s) => !/^english/i.test(s)),
    ];
  }
  if (!Object.keys(updates).length) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }
  updates.updated_at = new Date().toISOString();

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('jamb_mock_exams')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    if (isMissingTable(error)) return NextResponse.json(MIGRATION_PENDING, { status: 200 });
    console.error('[admin/jamb-mocks] update failed:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mock: data });
}

export async function DELETE(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const id = new URL(request.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing mock id.' }, { status: 400 });

  const supabase = createAdminClient();
  const { error } = await supabase.from('jamb_mock_exams').delete().eq('id', id);
  if (error) {
    if (isMissingTable(error)) return NextResponse.json(MIGRATION_PENDING, { status: 200 });
    console.error('[admin/jamb-mocks] delete failed:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
