import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler, readJson } from '@/lib/community/route';
import { processNotificationJob } from '@/lib/community/notifications';

export const dynamic = 'force-dynamic';

// Process notification fan-out jobs. Body: { jobId? } — when omitted, every
// queued or partially processed job is processed (chunked and idempotent).
export const POST = withCommunityHandler(async (request) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await readJson(request);
  if (body.jobId) return { results: [await processNotificationJob(body.jobId)] };
  const { data } = await adminClient().from('community_notification_jobs').select('id').in('status', ['queued', 'running']).order('created_at').limit(10);
  const results = [];
  for (const job of data || []) results.push(await processNotificationJob(job.id));
  return { results };
});
