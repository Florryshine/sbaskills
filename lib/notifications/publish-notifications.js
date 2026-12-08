import { createAdminClient } from '@/lib/supabase-admin';
import { isEligibleForContentNotification, buildContentNotification } from './content-notification-policy.mjs';

const PAGE_SIZE = 500;
const INSERT_BATCH_SIZE = 200;

/**
 * Sends an in-app announcement once per student and source item.
 * Call only after the content has successfully transitioned to published.
 */
export async function notifyStudentsOfPublishedContent(content) {
  if (!content?.sourceType || !content?.sourceId || !content?.title || !content?.actionUrl) {
    throw new Error('sourceType, sourceId, title and actionUrl are required for content notifications.');
  }

  const admin = createAdminClient();
  const dedupeKey = `${content.sourceType}:${content.sourceId}`;
  let offset = 0;
  let notified = 0;

  while (true) {
    const { data: profiles, error: profileError } = await admin
      .from('profiles')
      .select('id, role, is_active, target_exams, utme_subjects, weak_subjects, notification_preferences')
      .eq('is_active', true)
      .eq('role', 'student')
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);

    if (profileError) throw profileError;
    if (!profiles?.length) break;

    const eligible = profiles.filter((profile) => isEligibleForContentNotification(profile, content));
    const eligibleIds = eligible.map((profile) => profile.id);

    if (eligibleIds.length) {
      const { data: existing, error: existingError } = await admin
        .from('student_notifications')
        .select('user_id')
        .eq('type', 'CONTENT_RELEASED')
        .contains('metadata', { dedupe_key: dedupeKey })
        .in('user_id', eligibleIds);

      if (existingError) throw existingError;
      const alreadyNotified = new Set((existing || []).map((row) => row.user_id));
      const rows = eligible
        .filter((profile) => !alreadyNotified.has(profile.id))
        .map((profile) => buildContentNotification(profile.id, content, dedupeKey));

      for (let index = 0; index < rows.length; index += INSERT_BATCH_SIZE) {
        const batch = rows.slice(index, index + INSERT_BATCH_SIZE);
        const { error: insertError } = await admin.from('student_notifications').insert(batch);
        if (insertError) throw insertError;
        notified += batch.length;
      }
    }

    if (profiles.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return { notified, dedupeKey };
}
