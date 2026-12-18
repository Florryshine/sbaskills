import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { requireAdminApi } from '@/lib/require-admin-api';
import { uploadStoredAsset, removeStoredAsset } from '@/lib/storage/videoStorage';

export const runtime = 'nodejs';

const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

function clean(value, max = 160) {
  return String(value || '').trim().slice(0, max);
}

function parseMetadata(value) {
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new Error('Video metadata must be valid JSON.');
  }
}

export async function POST(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let knowledgeAssetId = null;
  let contentAssetId = null;
  let storagePath = null;
  let uploaded = false;
  const admin = createAdminClient();

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) {
      return NextResponse.json({ error: 'Choose a non-empty video file.' }, { status: 400 });
    }
    const mimeType = clean(file.type, 100).toLowerCase();
    if (!VIDEO_TYPES.has(mimeType)) {
      return NextResponse.json({ error: 'Unsupported video format. Export MP4 or WebM.' }, { status: 400 });
    }
    if (file.size > MAX_VIDEO_BYTES) {
      return NextResponse.json({ error: 'Video exceeds the 200 MB upload limit.' }, { status: 413 });
    }

    const title = clean(form.get('title'), 160) || 'SBA Creator Video';
    const caption = clean(form.get('caption'), 30000);
    const topic = clean(form.get('topic'), 160) || title;
    const source = form.get('source') === 'dance-content-studio' ? 'dance-content-studio' : 'overlay-video-studio';
    const metadata = parseMetadata(form.get('metadata'));
    const extension = mimeType === 'video/mp4' ? 'mp4' : mimeType === 'video/quicktime' ? 'mov' : 'webm';
    const safeTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'sba-video';

    const { data: knowledgeAsset, error: knowledgeError } = await admin.from('knowledge_assets').insert({
      keyword: topic, topic_type: 'creator_video', subject: 'General',
      summary: caption || title, status: 'active', source,
    }).select('id').single();
    if (knowledgeError) throw knowledgeError;
    knowledgeAssetId = knowledgeAsset.id;

    const { data: contentAsset, error: contentError } = await admin.from('content_assets').insert({
      knowledge_asset_id: knowledgeAssetId, asset_type: 'creator_video',
      platform: null, format: 'video', title, body: caption, status: 'draft',
      generated_by: source,
      metadata: { ...metadata, caption, creatorStudio: source, sourceFileMimeType: mimeType },
    }).select('id').single();
    if (contentError) throw contentError;
    contentAssetId = contentAsset.id;

    storagePath = `creator-videos/${knowledgeAssetId}/${Date.now()}-${safeTitle}.${extension}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    const stored = await uploadStoredAsset({
      supabase: admin,
      bucket: 'lesson-videos',
      storagePath,
      buffer,
      contentType: mimeType,
    });
    uploaded = true;

    const mergedMetadata = {
      ...metadata,
      caption,
      video_url: stored.url,
      video_storage_path: storagePath,
      storage_provider: stored.provider,
      mimeType,
      fileSizeBytes: file.size,
      durationSeconds: Number(form.get('durationSeconds')) || null,
      rendered_at: new Date().toISOString(),
    };
    const { error: updateError } = await admin.from('content_assets').update({
      title, body: caption, metadata: mergedMetadata, format: 'video', status: 'draft',
    }).eq('id', contentAssetId);
    if (updateError) throw updateError;

    const { error: mediaError } = await admin.from('media_files').insert({
      content_asset_id: contentAssetId,
      media_type: 'video',
      role: 'primary',
      position: 0,
      url: stored.url,
      storage_path: storagePath,
      mime_type: mimeType,
      file_size_bytes: file.size,
      duration_seconds: Number(form.get('durationSeconds')) || null,
      source: 'render',
      alt_text: title,
    });
    if (mediaError) throw mediaError;

    return NextResponse.json({ success: true, videoUrl: stored.url, contentAssetId, storagePath, provider: stored.provider });
  } catch (error) {
    if (uploaded && storagePath) {
      await removeStoredAsset({ supabase: admin, bucket: 'lesson-videos', storagePath }).catch((cleanupError) => {
        console.error('Creator video R2 cleanup failed:', cleanupError);
      });
    }
    if (contentAssetId) await admin.from('content_assets').delete().eq('id', contentAssetId);
    if (knowledgeAssetId) await admin.from('knowledge_assets').delete().eq('id', knowledgeAssetId);
    console.error('Creator video R2 upload failed:', error);
    return NextResponse.json({ error: error.message || 'Could not save creator video.' }, { status: 500 });
  }
}
