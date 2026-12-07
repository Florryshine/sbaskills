// app/api/admin/meme-loops/save/route.js
//
// Same shape and same "why runInBackground" reasoning as
// quote-loops/save — see that file's header for the full explanation of
// the Vercel-timeout fix this mirrors. Only the asset_type filter,
// bucket implied by the client upload, and created_by label differ.

import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { generateAllMetadata, applyPlatformMetadata } from '@/lib/metadata-engine';
import { runInBackground } from '@/lib/backgroundTask';
import { requireAdminApi } from '@/lib/require-admin-api';

export const maxDuration = 60;

export async function POST(request) {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { contentAssetId, videoUrl, durationSeconds, autoPublish = true } = body || {};
  if (!contentAssetId || !videoUrl) {
    return NextResponse.json({ error: 'contentAssetId and videoUrl are required' }, { status: 400 });
  }

  const supabase = createAdminClient();

  const { data: contentAsset, error: fetchError } = await supabase
    .from('content_assets')
    .select('id, title, body, asset_type, knowledge_asset_id, metadata')
    .eq('id', contentAssetId)
    .eq('asset_type', 'meme_loop')
    .single();
  if (fetchError || !contentAsset) {
    return NextResponse.json({ error: 'Meme-loop content asset not found' }, { status: 404 });
  }

  const { data: existingMedia } = await supabase
    .from('media_files')
    .select('id')
    .eq('content_asset_id', contentAssetId)
    .eq('media_type', 'video')
    .eq('role', 'primary')
    .maybeSingle();

  if (existingMedia) {
    const { error: updateError } = await supabase
      .from('media_files')
      .update({ url: videoUrl, duration_seconds: durationSeconds || null })
      .eq('id', existingMedia.id);
    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }
  } else {
    const { error: insertError } = await supabase.from('media_files').insert({
      content_asset_id: contentAssetId,
      media_type: 'video',
      role: 'primary',
      position: 0,
      url: videoUrl,
      duration_seconds: durationSeconds || null,
      source: 'render',
      alt_text: contentAsset.title,
    });
    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }
  }

  await supabase.from('content_assets').update({ status: 'approved' }).eq('id', contentAssetId);

  const response = NextResponse.json({ success: true, videoUrl });

  runInBackground(async () => {
    let updatedMetadata = contentAsset.metadata || {};
    if (!updatedMetadata.cross_platform_metadata && !updatedMetadata.youtube && !updatedMetadata.tiktok) {
      try {
        const { data: knowledgeAsset } = await supabase
          .from('knowledge_assets')
          .select('*')
          .eq('id', contentAsset.knowledge_asset_id)
          .single();

        if (knowledgeAsset) {
          const metadataSource = {
            ...knowledgeAsset,
            keyword: [contentAsset.title, contentAsset.metadata?.punchline].filter(Boolean).join(' — ') || knowledgeAsset.keyword,
            summary: [knowledgeAsset.summary, contentAsset.body, contentAsset.metadata?.punchline]
              .filter(Boolean)
              .join('\n\n'),
          };
          const allMetadata = await generateAllMetadata(metadataSource);

          const platforms = ['youtube', 'tiktok', 'instagram', 'facebook', 'linkedin', 'telegram'];
          for (const platform of platforms) {
            if (allMetadata[platform]) {
              const platformAssetType = platform === 'youtube' ? 'youtube_short' :
                                        platform === 'tiktok' ? 'tiktok_video' :
                                        platform === 'instagram' ? 'instagram_carousel' :
                                        platform === 'facebook' ? 'facebook_post' :
                                        platform === 'linkedin' ? 'linkedin_post' : 'telegram_post';

              const { data: existingPlatformAsset } = await supabase
                .from('content_assets')
                .select('id, metadata')
                .eq('knowledge_asset_id', contentAsset.knowledge_asset_id)
                .eq('platform', platform)
                .eq('format', 'video')
                .contains('metadata', { source_content_asset_id: contentAssetId })
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

              const enrichedMetadata = {
                ...applyPlatformMetadata({}, allMetadata, platform),
                source_content_asset_id: contentAssetId,
              };

              if (existingPlatformAsset) {
                await supabase
                  .from('content_assets')
                  .update({ metadata: enrichedMetadata })
                  .eq('id', existingPlatformAsset.id);
              } else {
                await supabase.from('content_assets').insert({
                  knowledge_asset_id: contentAsset.knowledge_asset_id,
                  asset_type: platformAssetType,
                  platform: platform,
                  format: 'video',
                  title: allMetadata[platform].title || contentAsset.title,
                  body: allMetadata[platform].caption || allMetadata[platform].description || contentAsset.body,
                  metadata: enrichedMetadata,
                  status: 'draft',
                  generated_by: 'metadata-engine-auto',
                });
              }
            }
          }

          updatedMetadata = { ...contentAsset.metadata, cross_platform_metadata: allMetadata };
          await supabase
            .from('content_assets')
            .update({ metadata: updatedMetadata })
            .eq('id', contentAssetId);
        }
      } catch (metaErr) {
        console.warn('Metadata generation failed, continuing without:', metaErr.message);
      }
    }

    if (autoPublish) {
      try {
        const { data: channels } = await supabase
          .from('social_channels_v2')
          .select('id, platform')
          .eq('is_active', true)
          .in('platform', ['youtube', 'tiktok', 'instagram', 'facebook', 'linkedin', 'telegram']);

        if (channels && channels.length > 0) {
          const jobsToCreate = [];
          const videoPlatforms = ['youtube', 'tiktok', 'instagram', 'facebook'];

          for (const channel of channels) {
            if (videoPlatforms.includes(channel.platform)) {
              const { data: platformAsset } = await supabase
                .from('content_assets')
                .select('id')
                .eq('knowledge_asset_id', contentAsset.knowledge_asset_id)
                .eq('platform', channel.platform)
                .eq('format', 'video')
                .contains('metadata', { source_content_asset_id: contentAssetId })
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

              const targetAssetId = platformAsset?.id || contentAssetId;

              jobsToCreate.push({
                content_asset_id: targetAssetId,
                channel_id: channel.id,
                status: 'queued',
                created_by: 'meme-loop-auto-publish',
              });
            }
          }

          if (jobsToCreate.length > 0) {
            await supabase.from('publish_jobs').insert(jobsToCreate);
          }
        }
      } catch (jobErr) {
        console.warn('Auto-publish job creation failed:', jobErr.message);
      }
    }
  });

  return response;
}
