import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { authorizeCronRequest } from '@/lib/cronAuth';
import { runContentFactory } from '@/lib/content-factory';
import { getDueSocialAutopilotSlots } from '@/lib/social-autopilot/schedule.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TIME_ZONE = 'Africa/Lagos';
const PLATFORM_ALLOWLIST = new Set(['facebook', 'instagram', 'linkedin', 'telegram']);

async function claimSlot(supabase, slot) {
  const payload = {
    slot_key: slot.slotKey,
    local_date: slot.localDate,
    slot_hour: slot.hour,
    scheduled_at: slot.scheduledAt,
    format_hint: slot.format,
    status: 'processing',
    attempt_count: 1,
    updated_at: new Date().toISOString(),
  };
  const { data: inserted, error: insertError } = await supabase
    .from('social_autopilot_runs')
    .upsert(payload, { onConflict: 'slot_key', ignoreDuplicates: true })
    .select('id')
    .maybeSingle();

  if (insertError) throw insertError;
  if (inserted?.id) return inserted.id;

  const { data: existing, error: readError } = await supabase
    .from('social_autopilot_runs')
    .select('id,status,attempt_count,content_asset_ids,publish_job_count,updated_at')
    .eq('slot_key', slot.slotKey)
    .maybeSingle();
  if (readError) throw readError;
  if (!existing || existing.attempt_count >= 3) return null;
  // Never regenerate a partially completed slot: it may already have live publish jobs.
  // Keep it failed for admin review instead of risking duplicate posts.
  if ((existing.content_asset_ids || []).length || (existing.publish_job_count || 0) > 0) return null;

  const isRetryableFailure = existing.status === 'failed';
  const isStaleClaim = existing.status === 'processing'
    && Date.now() - new Date(existing.updated_at).getTime() > 5 * 60 * 1000;
  if (!isRetryableFailure && !isStaleClaim) return null;

  const { data: retried, error: retryError } = await supabase
    .from('social_autopilot_runs')
    .update({
      status: 'processing',
      attempt_count: existing.attempt_count + 1,
      error_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', existing.id)
    .eq('status', existing.status)
    .select('id')
    .maybeSingle();
  if (retryError) throw retryError;
  return retried?.id || null;
}

async function generateSlot(supabase, slot, runId) {
  const { data: channels, error: channelError } = await supabase
    .from('social_channels_v2')
    .select('id,platform,label')
    .eq('is_active', true)
    .in('platform', [...PLATFORM_ALLOWLIST])
    .order('platform');
  if (channelError) throw channelError;
  if (!channels?.length) throw new Error('No active supported social channels are connected.');

  const platforms = [...new Set(channels.map((channel) => channel.platform))];
  const { data: recentRuns, error: recentError } = await supabase
    .from('social_autopilot_runs')
    .select('knowledge_asset_id')
    .not('knowledge_asset_id', 'is', null)
    .gte('created_at', new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString())
    .neq('id', runId);
  if (recentError) throw recentError;
  const recentlyUsed = new Set((recentRuns || []).map((run) => run.knowledge_asset_id));

  const { data: assets, error: assetError } = await supabase
    .from('knowledge_assets')
    .select('id,keyword,subject,summary')
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .limit(150);
  if (assetError) throw assetError;
  const eligible = (assets || []).filter((asset) => asset.keyword && asset.summary && !recentlyUsed.has(asset.id));
  if (!eligible.length) throw new Error('No unused approved Knowledge Assets with both a topic and summary are available.');

  // Deterministic selection makes retries use the same source topic.
  const seed = [...slot.slotKey].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const asset = eligible[seed % eligible.length];
  await supabase.from('social_autopilot_runs').update({
    knowledge_asset_id: asset.id,
    metadata: { platforms, channel_count: channels.length, format_hint: slot.format },
    updated_at: new Date().toISOString(),
  }).eq('id', runId);

  const platformOptions = Object.fromEntries(platforms.map((platform) => [platform, { formatHint: slot.format, singleVariant: true }]));
  const generated = await runContentFactory(asset.id, platforms, platformOptions);
  const successfulPlatforms = new Set((generated.succeeded || []).map((item) => item.platform));
  const failedPlatforms = (generated.failed || []).map((item) => item.platform);
  const generatedIds = (generated.succeeded || []).flatMap((item) => item.ids || []);
  if (generatedIds.length) {
    const { error: generatedCheckpointError } = await supabase.from('social_autopilot_runs').update({
      content_asset_ids: generatedIds,
      updated_at: new Date().toISOString(),
    }).eq('id', runId);
    if (generatedCheckpointError) throw generatedCheckpointError;
  }
  if (!successfulPlatforms.size) {
    throw new Error(`Content generation failed for all platforms: ${JSON.stringify(generated.failed || [])}`);
  }

  const contentIds = [];
  let jobCount = 0;
  for (const platform of platforms) {
    if (!successfulPlatforms.has(platform)) continue;
    const { data: candidates, error: candidateError } = await supabase
      .from('content_assets')
      .select('id,asset_type,format,title,body')
      .eq('knowledge_asset_id', asset.id)
      .eq('platform', platform)
      .eq('status', 'draft')
      .order('created_at', { ascending: false })
      .limit(10);
    if (candidateError) throw candidateError;

    let candidate = null;
    let media = null;
    for (const row of (candidates || []).filter((item) =>
      ['carousel', 'image'].includes(item.format) && item.body?.trim()
    )) {
      const { data: rowMedia, error: mediaError } = await supabase
        .from('media_files')
        .select('id,url')
        .eq('content_asset_id', row.id)
        .order('position', { ascending: true });
      if (mediaError) throw mediaError;
      if (rowMedia?.length && rowMedia.every((item) => item.url)) {
        candidate = row;
        media = rowMedia;
        break;
      }
    }
    if (!candidate) throw new Error(`Generated media is not ready for ${platform}; generated drafts are retained for review.`);

    const { error: approveError } = await supabase
      .from('content_assets')
      .update({ status: 'approved' })
      .eq('id', candidate.id)
      .eq('status', 'draft');
    if (approveError) throw approveError;

    contentIds.push(candidate.id);
    const platformChannels = channels.filter((channel) => channel.platform === platform);
    const { data: existingJobs, error: jobsReadError } = await supabase
      .from('publish_jobs')
      .select('channel_id')
      .eq('content_asset_id', candidate.id);
    if (jobsReadError) throw jobsReadError;
    const existingChannelIds = new Set((existingJobs || []).map((job) => job.channel_id));
    const jobs = platformChannels
      .filter((channel) => !existingChannelIds.has(channel.id))
      .map((channel) => ({
        content_asset_id: candidate.id,
        channel_id: channel.id,
        status: 'scheduled',
        scheduled_at: slot.scheduledAt,
        created_by: 'social-autopilot',
      }));
    if (jobs.length) {
      const { error: insertJobsError } = await supabase.from('publish_jobs').insert(jobs);
      if (insertJobsError) throw insertJobsError;
      jobCount += jobs.length;
    }
    const { error: checkpointError } = await supabase.from('social_autopilot_runs').update({
      content_asset_ids: contentIds,
      publish_job_count: jobCount,
      updated_at: new Date().toISOString(),
    }).eq('id', runId);
    if (checkpointError) throw checkpointError;
  }

  if (failedPlatforms.length) {
    throw new Error(`Some platform generators failed; successful platform jobs were queued, failed platforms: ${failedPlatforms.join(', ')}`);
  }
  return { contentIds, jobCount, assetId: asset.id, platforms };
}

export async function GET(request) {
  const authError = authorizeCronRequest(request, 'authorization');
  if (authError) return authError;

  const supabase = createAdminClient();
  const now = new Date();
  const due = getDueSocialAutopilotSlots(now);
  const results = [];

  for (const slot of due) {
    let runId;
    try {
      runId = await claimSlot(supabase, slot);
      if (!runId) {
        results.push({ slot: slot.slotKey, status: 'already_claimed_or_completed' });
        continue;
      }
      const result = await generateSlot(supabase, slot, runId);
      const { error: finishError } = await supabase
        .from('social_autopilot_runs')
        .update({
          status: 'completed',
          content_asset_ids: result.contentIds,
          publish_job_count: result.jobCount,
          error_message: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', runId);
      if (finishError) throw finishError;
      results.push({ slot: slot.slotKey, status: 'completed', ...result });
    } catch (error) {
      if (runId) {
        await supabase.from('social_autopilot_runs').update({
          status: 'failed',
          error_message: String(error?.message || error).slice(0, 2000),
          updated_at: new Date().toISOString(),
        }).eq('id', runId);
      }
      results.push({ slot: slot.slotKey, status: 'failed', error: String(error?.message || error) });
    }
  }

  return NextResponse.json({
    timezone: TIME_ZONE,
    checkedAt: now.toISOString(),
    dueSlots: due.length,
    processed: results.length,
    results,
  });
}
