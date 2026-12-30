import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { moderate } from '@/lib/community/service';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Hard-delete (staff only in SQL). Also removes any attached files from R2.
export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const { data: message } = await auth.supabase.from('community_messages').select('attachments').eq('id', body.messageId).maybeSingle();
  await moderate.purgeMessage(auth.supabase, body.messageId, body.reason);
  for (const attachment of message?.attachments || []) {
    try {
      const { deleteCommunityFile } = await import('@/lib/community/r2');
      await deleteCommunityFile(attachment.url);
    } catch (error) {
      console.error('[community] file delete failed', error?.message || error);
    }
  }
  return { ok: true };
});
