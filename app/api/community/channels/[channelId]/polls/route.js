import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityStaff } from '@/lib/community/auth';
import { createPoll, listMessages } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Tutors/admins create a poll in a channel (the database enforces who may).
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityStaff();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const result = await createPoll(auth.supabase, params.channelId, body);
  // Return the timeline row too, so the client can render it immediately.
  // Match by id: under concurrency "the newest message" may be a different one.
  const page = await listMessages(auth.supabase, params.channelId, { after: result.message_id - 1, limit: 1 });
  return { ...result, message: page.rows?.find((row) => row.id === result.message_id) || null };
});
