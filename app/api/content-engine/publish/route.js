import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';
import { notifyStudentsOfPublishedContent } from '@/lib/notifications/publish-notifications';

export async function POST(request) {
  try {
    const { draftId } = await request.json();
    if (!draftId) {
      return NextResponse.json({ error: 'draftId required' }, { status: 400 });
    }

    const supabase = createRouteHandlerClient();

    const { data: draft, error: fetchError } = await supabase
      .from('content_drafts')
      .select('*')
      .eq('id', draftId)
      .single();

    if (fetchError || !draft) {
      return NextResponse.json({ error: 'Draft not found' }, { status: 404 });
    }

    if (!draft.url_slug || !draft.title || !draft.content) {
      return NextResponse.json(
        { error: 'Draft is missing title, url_slug, or content and cannot be published' },
        { status: 400 }
      );
    }

    const wasAlreadyPublished = draft.status === 'published';
    const { data: updatedDraft, error: updateDraftError } = await supabase
      .from('content_drafts')
      .update({ status: 'published', published_at: wasAlreadyPublished ? draft.published_at : new Date().toISOString() })
      .eq('id', draftId)
      .select()
      .single();

    if (updateDraftError) {
      console.error('Update draft status failed:', updateDraftError);
      return NextResponse.json({ error: 'Failed to publish: ' + updateDraftError.message }, { status: 500 });
    }

    if (draft.queue_id) {
      await supabase.from('content_queue').update({ status: 'published' }).eq('id', draft.queue_id);
    }

    let notificationsQueued = 0;
    if (!wasAlreadyPublished) {
      try {
        const result = await notifyStudentsOfPublishedContent({
          sourceType: 'blog',
          sourceId: updatedDraft.id,
          title: `New on SBA: ${updatedDraft.title}`,
          body: 'A new learning article is available. Open it when you are ready to study.',
          actionUrl: `/blog/${updatedDraft.url_slug}`,
        });
        notificationsQueued = result.notified;
      } catch (notificationError) {
        // Publishing must remain successful if the optional notification step fails.
        console.error('[content-publish] Student notification failed:', notificationError);
      }
    }

    return NextResponse.json({
      success: true,
      draftId: updatedDraft.id,
      slug: updatedDraft.url_slug,
      notificationsQueued,
    });
  } catch (error) {
    console.error('Publish error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
