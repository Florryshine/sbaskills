// app/api/asset-images/[id]/host/route.js
import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { downloadImageBuffer } from '@/lib/image-search';
import { uploadStoredAsset } from '@/lib/storage/videoStorage.js';

const BUCKET = 'asset-images';

export async function POST(request, { params }) {
  const { id } = params;
  const { response } = await requireAdminApi();
  if (response) return response;

  try {
    const supabase = createAdminClient();

    const { data: image, error: fetchError } = await supabase
      .from('asset_images')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchError || !image) {
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }

    // Already hosted — nothing to do, just return it
    if (image.hosted) {
      return NextResponse.json({ success: true, image });
    }

    const buffer = await downloadImageBuffer(image.url);
    const ext = image.url.split('.').pop().split('?')[0].slice(0, 4) || 'jpg';
    const path = `images/knowledge-assets/${image.knowledge_asset_id}/${image.source}-${id}.${ext}`;
    const stored = await uploadStoredAsset({ supabase, bucket: BUCKET, storagePath: path, buffer, contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}` });

    const { data: updated, error: updateError } = await supabase
      .from('asset_images')
      .update({ url: stored.url, storage_path: path, hosted: true })
      .eq('id', id)
      .select()
      .single();

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, image: updated });
  } catch (error) {
    console.error('❌ Image hosting error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
