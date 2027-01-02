import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { editMessage, deleteMessage } from '@/lib/community/service';
import { communityUrlPrefix, isR2Configured } from '@/lib/community/r2';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

export const PATCH = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const { data: message } = await auth.supabase.from('community_messages').select('community_id').eq('id', params.messageId).maybeSingle();
  // Fail closed: with no storage configured there are no legitimate uploads.
  if (!isR2Configured() && Array.isArray(body.attachments) && body.attachments.length > 0) {
    throw new CommunityError(503, 'storage_unavailable', 'Attachments are not available on this deployment yet.');
  }
  const allowedUrlPrefix = isR2Configured() ? communityUrlPrefix(message?.communityId || message?.community_id) : undefined;
  const result = await editMessage(auth.supabase, params.messageId, { content: body.content, attachments: body.attachments, allowedUrlPrefix });
  return { message: result?.message ?? result };
});

export const DELETE = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const result = await deleteMessage(auth.supabase, params.messageId, body.reason);
  return result;
});
