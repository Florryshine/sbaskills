import { NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/lib/cronAuth';
import { adminClient } from '@/lib/community/auth';
import { processNotificationJob } from '@/lib/community/notifications';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Scheduled drain for community notification fan-out jobs (announcements,
// @everyone / @group mentions, live reminders). The message route processes a
// small budget inline; anything left over is finished here, so a large
// community never depends on an admin clicking a button.
export async function GET(request) {
  const authError = authorizeCronRequest(request, 'authorization');
  if (authError) return authError;

  try {
    const { data, error } = await adminClient()
      .from('community_notification_jobs')
      .select('id')
      .in('status', ['queued', 'running'])
      .order('created_at')
      .limit(10);
    if (error) throw error;
    const results = [];
    for (const job of data || []) {
      results.push(await processNotificationJob(job.id));
    }
    return NextResponse.json({ success: true, processed: results.length, results });
  } catch (error) {
    console.error('[community-jobs] Failed:', error?.message || error);
    return NextResponse.json({ error: error?.message || 'Community job processing failed.' }, { status: 500 });
  }
}
