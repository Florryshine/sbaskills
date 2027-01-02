import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { authorizeCronRequest } from '@/lib/cronAuth';
import { publishToPlatform } from '@/lib/services/social-publisher';

// Scheduled publishing is server-only and must fail closed without CRON_SECRET.
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request) {
  const authError = authorizeCronRequest(request, 'authorization');
  if (authError) return authError;

  const supabase = createAdminClient();
  const now = new Date().toISOString();

  // Bound each invocation so a large backlog cannot exhaust a serverless request.
  const { data: posts, error } = await supabase
    .from('social_post_drafts')
    .select('*')
    .eq('status', 'scheduled')
    .lte('scheduled_at', now)
    .is('postiz_id', null)
    .order('scheduled_at', { ascending: true })
    .limit(25);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const results = [];

  for (const post of posts || []) {
    try {
      const platform = post.platforms?.[0] || 'facebook';
      const { data: channel, error: channelError } = await supabase
        .from('social_channels')
        .select('*')
        .eq('platform', platform)
        .single();

      if (channelError || !channel) {
        throw new Error(`No channel configured for ${platform}`);
      }

      const externalId = await publishToPlatform(
        platform,
        channel,
        post.caption,
        post.image_urls || null
      );

      const { error: updateError } = await supabase
        .from('social_post_drafts')
        .update({
          status: 'published',
          postiz_id: externalId,
          published_at: now,
          error_message: null,
        })
        .eq('id', post.id)
        .eq('status', 'scheduled')
        .is('postiz_id', null);

      if (updateError) throw updateError;

      await supabase.from('social_publish_history').insert({
        post_id: post.id,
        platform,
        status: 'success',
        postiz_response: { externalId },
      });

      results.push({ id: post.id, status: 'success', externalId });
    } catch (error) {
      const retryCount = (post.retry_count || 0) + 1;
      const newStatus = retryCount >= 3 ? 'failed' : 'scheduled';
      await supabase
        .from('social_post_drafts')
        .update({
          retry_count: retryCount,
          status: newStatus,
          error_message: String(error?.message || error).slice(0, 1000),
        })
        .eq('id', post.id)
        .eq('status', 'scheduled')
        .is('postiz_id', null);

      results.push({
        id: post.id,
        status: 'error',
        message: String(error?.message || error),
      });
    }
  }

  return NextResponse.json({ processed: results.length, results });
}
