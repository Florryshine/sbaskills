import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { requireAdminApi } from '@/lib/require-admin-api';

export async function GET() {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('video_scripts')
    .select('*, content_assets(platform, title, knowledge_assets(keyword))')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}

export async function DELETE(request) {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;
  const id = request.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
  const supabase = createAdminClient();
  const { error } = await supabase.from('video_scripts').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
