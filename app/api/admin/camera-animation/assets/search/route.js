import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';

export const runtime = 'nodejs';

export async function GET(request) {
  try {
    const session = createRouteHandlerClient();
    const { data: { user }, error } = await session.auth.getUser();
    if (error || !user) return NextResponse.json({ error: 'Sign in as an admin to search 3D assets.' }, { status: 401 });
    const { data: profile } = await session.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (profile?.role !== 'admin') return NextResponse.json({ error: 'Admin access is required.' }, { status: 403 });

    const query = String(new URL(request.url).searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
    if (query.length < 2) return NextResponse.json({ results: [] });

    const response = await fetch('https://api.polyhaven.com/assets?t=models', {
      headers: { 'User-Agent': 'ShineyBrainAcademy-AnimationStudio/1.0' },
      next: { revalidate: 3600 },
    });
    if (!response.ok) throw new Error(`Poly Haven returned HTTP ${response.status}`);
    const catalog = await response.json();
    const terms = query.split(/\s+/).filter(Boolean);
    const results = Object.entries(catalog)
      .map(([id, asset]) => ({
        id,
        name: asset.name || id,
        description: asset.description || '',
        category: asset.category || '',
        tags: Array.isArray(asset.tags) ? asset.tags : [],
        thumbnail: asset.thumbnail_url || null,
        downloads: Number(asset.download_count) || 0,
        url: `https://polyhaven.com/a/${encodeURIComponent(id)}`,
        license: 'CC0',
      }))
      .filter((asset) => {
        const haystack = [asset.id, asset.name, asset.description, asset.category, ...asset.tags].join(' ').toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .sort((a, b) => b.downloads - a.downloads)
      .slice(0, 30);

    return NextResponse.json({ results, source: 'Poly Haven', license: 'CC0' });
  } catch (error) {
    console.error('[camera-animation] Poly Haven search failed:', error);
    return NextResponse.json({ error: 'Could not search Poly Haven right now. You can still open its model library directly.' }, { status: 502 });
  }
}
