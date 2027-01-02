import { NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/lib/cronAuth';
import { adminClient } from '@/lib/community/auth';
import { processNotificationJob } from '@/lib/community/notifications';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// External scheduler drain for community notification fan-out jobs
// (announcements, @everyone / @group mentions, live reminders).
// Keep each request bounded so free external schedulers with short HTTP
// timeouts can safely invoke this endpoint. Remaining work stays queued and
// is picked up by the next scheduled run.
const JOB_LIMIT = 1;
const NOTIFICATION_BATCH_SIZE = 250;
const MAX_BATCHES_PER_JOB = 4;

export async function GET(request) {
  const authError = authorizeCronRequest(request, 'authorization');
  if (authError) return authError;

  try {
    const { data, error } = await adminClient()
      .from('community_notification_jobs')
      .select('id')
      .in('status', ['queued', 'running'])
      .order('created_at')
      .limit(JOB_LIMIT);
    if (error) throw error;

    const results = [];
    for (const job of data || []) {
      results.push(await processNotificationJob(job.id, NOTIFICATION_BATCH_SIZE, {
        maxBatches: MAX_BATCHES_PER_JOB,
      }));
    }

    return NextResponse.json({
      success: true,
      processed: results.length,
      batchLimit: NOTIFICATION_BATCH_SIZE * MAX_BATCHES_PER_JOB,
      results,
    });
  } catch (error) {
    console.error('[community-jobs] Failed:', error?.message || error);
    return NextResponse.json({ error: error?.message || 'Community job processing failed.' }, { status: 500 });
  }
}
