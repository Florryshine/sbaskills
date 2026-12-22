import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { requireAdminApi } from '@/lib/require-admin-api';

export async function POST(request) {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  try {
    const { storagePath, videoUrl, title, description, affirmations, durationSeconds, fileSize, mimeType } = await request.json();
    if (!storagePath || !videoUrl || !String(title || '').trim()) {
      return NextResponse.json({ error: 'Uploaded video details and title are required.' }, { status: 400 });
    }
    const head = await fetch(videoUrl, { method: 'HEAD' });
    if (!head.ok) return NextResponse.json({ error: 'Cloudflare video upload could not be verified. Nothing was saved to the database.' }, { status: 502 });
    const admin = createAdminClient();
    const cleanTitle = String(title).trim().slice(0, 180);
    const caption = String(description || '').trim().slice(0, 5000);
    const lines = Array.isArray(affirmations) ? affirmations.map(x => String(x).trim()).filter(Boolean).slice(0, 30) : [];
    const { data: knowledge, error: knowledgeError } = await admin.from('knowledge_assets').insert({
      keyword: cleanTitle,
      topic_type: 'creator_video',
      subject: 'General',
      summary: caption || cleanTitle,
      raw_content: lines.join('\n').slice(0, 12000),
      learning_objectives: [],
      key_concepts: lines.slice(0, 20),
      definitions: [], examples: [], facts: [], common_mistakes: [], sub_topics: [],
      status: 'active',
      source: 'affirmation_studio',
    }).select('id').single();
    if (knowledgeError) throw new Error('Knowledge record could not be saved: ' + knowledgeError.message);

    const { data: asset, error: assetError } = await admin.from('content_assets').insert({
      knowledge_asset_id: knowledge.id,
      asset_type: 'affirmation_video',
      platform: null,
      format: 'video',
      title: cleanTitle,
      body: caption,
      status: 'approved',
      generated_by: 'affirmation-studio',
      metadata: {
        description: caption,
        hashtags: ['#ShineyBrainAcademy', '#JAMB', '#Affirmations'],
        tags: ['jamb affirmations', 'study motivation nigeria', 'exam confidence', 'shiney brain academy'],
        affirmations: lines,
        storage_provider: 'r2',
        video_storage_path: storagePath,
        duration_seconds: Number(durationSeconds) || null,
      },
    }).select('id').single();
    if (assetError) {
      await admin.from('knowledge_assets').delete().eq('id', knowledge.id);
      throw new Error('Content record could not be saved: ' + assetError.message);
    }

    const { error: mediaError } = await admin.from('media_files').insert({
      content_asset_id: asset.id,
      media_type: 'video',
      role: 'primary',
      position: 0,
      url: videoUrl,
      storage_path: storagePath,
      duration_seconds: Number(durationSeconds) || null,
      file_size_bytes: Number(fileSize) || null,
      mime_type: mimeType || 'video/webm',
      source: 'render',
      alt_text: cleanTitle,
    });
    if (mediaError) {
      await admin.from('content_assets').delete().eq('id', asset.id);
      await admin.from('knowledge_assets').delete().eq('id', knowledge.id);
      throw new Error('Media record could not be saved: ' + mediaError.message);
    }
    return NextResponse.json({ success: true, contentAssetId: asset.id, videoUrl, storagePath });
  } catch (error) {
    console.error('Affirmation save failed:', error);
    return NextResponse.json({ error: error.message || 'Could not save affirmation video.' }, { status: 500 });
  }
}
