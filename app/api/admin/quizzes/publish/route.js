import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { notifyStudentsOfPublishedContent } from '@/lib/notifications/publish-notifications';

export async function POST(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const quizId = typeof body?.quizId === 'string' ? body.quizId : '';
  const publish = body?.publish === true;
  if (!quizId) return NextResponse.json({ error: 'quizId is required.' }, { status: 400 });

  const admin = createAdminClient();
  const { data: quiz, error: quizError } = await admin
    .from('quizzes')
    .select('id, title, description, is_published, knowledge_asset_id')
    .eq('id', quizId)
    .maybeSingle();
  if (quizError) return NextResponse.json({ error: quizError.message }, { status: 500 });
  if (!quiz) return NextResponse.json({ error: 'Quiz not found.' }, { status: 404 });

  const { error: updateError } = await admin
    .from('quizzes')
    .update({ is_published: publish })
    .eq('id', quizId);
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

  let notificationsQueued = 0;
  if (publish && !quiz.is_published) {
    let examType = null;
    let subject = null;
    if (quiz.knowledge_asset_id) {
      const { data: asset } = await admin
        .from('knowledge_assets')
        .select('subject, exam_type')
        .eq('id', quiz.knowledge_asset_id)
        .maybeSingle();
      subject = asset?.subject || null;
      examType = Array.isArray(asset?.exam_type) ? asset.exam_type[0] || null : null;
    }

    try {
      const result = await notifyStudentsOfPublishedContent({
        sourceType: 'quiz',
        sourceId: quiz.id,
        title: `New quiz: ${quiz.title}`,
        body: quiz.description || 'A new practice quiz is available.',
        actionUrl: `/quizzes/${quiz.id}`,
        subject,
        examType,
      });
      notificationsQueued = result.notified;
    } catch (notificationError) {
      console.error('[quiz-publish] Student notification failed:', notificationError);
    }
  }

  return NextResponse.json({ success: true, published: publish, notificationsQueued });
}
