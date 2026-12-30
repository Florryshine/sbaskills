import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { editMessage, deleteMessage } from '@/lib/community/service';
import { communityUrlPrefix, isR2Configured } from '@/lib/community/r2';

export const dynamic = 'force-dynamic';

export const PATCH = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const { data: message } = await auth.supabase.from('community_messages').select('community_id').eq('id', params.messageId).maybeSingle();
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
