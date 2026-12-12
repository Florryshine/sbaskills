import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createAdminClient } from '@/lib/supabase-admin';
import { getTemplateById } from '@/lib/template-studio/catalog.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getAdminUser() {
  const cookieStore = cookies();
  const auth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { cookies: { get(name) { return cookieStore.get(name)?.value; }, set() {}, remove() {} } },
  );
  const { data: { user }, error } = await auth.auth.getUser();
  if (error || !user) return null;
  const admin = createAdminClient();
  const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle();
  return profile?.role === 'admin' ? user : null;
}

export async function POST(request) {
  try {
    const user = await getAdminUser();
    if (!user) return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });

    const body = await request.json();
    const template = getTemplateById(body.templateId);
    if (!template) return NextResponse.json({ error: 'Unknown upstream template.' }, { status: 400 });
    if (!body.spec || typeof body.spec !== 'object' || Array.isArray(body.spec)) {
      return NextResponse.json({ error: 'A template-specific spec object is required.' }, { status: 400 });
    }
    const spec = { ...body.spec };
    // Output paths and custom template overrides are controlled by the worker,
    // never by a browser request.
    delete spec.out;
    delete spec.template;
    if (JSON.stringify(spec).length > 24000) {
      return NextResponse.json({ error: 'Render spec is too large (24 KB maximum).' }, { status: 413 });
    }

    const admin = createAdminClient();
    if (body.knowledgeAssetId) {
      const { data, error } = await admin.from('knowledge_assets').select('id').eq('id', body.knowledgeAssetId).maybeSingle();
      if (error || !data) return NextResponse.json({ error: 'Knowledge Asset not found.' }, { status: 404 });
    }
    if (body.contentAssetId) {
      const { data, error } = await admin.from('content_assets').select('id').eq('id', body.contentAssetId).maybeSingle();
      if (error || !data) return NextResponse.json({ error: 'Content Asset not found.' }, { status: 404 });
    }

    const { data: job, error } = await admin.from('upstream_template_jobs').insert({
      template_id: template.id,
      title: String(body.title || template.name).trim().slice(0, 200),
      spec,
      knowledge_asset_id: body.knowledgeAssetId || null,
      content_asset_id: body.contentAssetId || null,
      created_by: user.id,
      status: 'queued',
      stage: 'queued',
      stage_message: 'Waiting for the SBA upstream renderer worker.',
    }).select('id,template_id,title,status,stage,created_at').single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, job }, { status: 202 });
  } catch (error) {
    console.error('[template-studio/render] queue error:', error);
    return NextResponse.json({ error: error.message || 'Could not queue render.' }, { status: 500 });
  }
}

export async function GET(request) {
  try {
    const user = await getAdminUser();
    if (!user) return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id is required.' }, { status: 400 });
    const admin = createAdminClient();
    const { data, error } = await admin.from('upstream_template_jobs').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: 'Render job not found.' }, { status: 404 });
    return NextResponse.json({ success: true, job: data });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not load render job.' }, { status: 500 });
  }
}
