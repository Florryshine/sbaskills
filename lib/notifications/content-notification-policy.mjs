export function isEligibleForContentNotification(profile, { examType = null, subject = null } = {}) {
  if (!profile || profile.is_active === false || profile.role !== 'student') return false;

  const preferences = profile.notification_preferences || {};
  if (preferences.new_courses === false) return false;

  if (examType) {
    const exams = Array.isArray(profile.target_exams) ? profile.target_exams : [];
    if (exams.length && !exams.some((value) => String(value).toLowerCase() === String(examType).toLowerCase())) {
      return false;
    }
  }

  if (subject) {
    const subjects = [
      ...(Array.isArray(profile.utme_subjects) ? profile.utme_subjects : []),
      ...(Array.isArray(profile.weak_subjects) ? profile.weak_subjects : []),
    ];
    if (subjects.length && !subjects.some((value) => String(value).toLowerCase() === String(subject).toLowerCase())) {
      return false;
    }
  }

  return true;
}

export function buildContentNotification(profileId, content, dedupeKey) {
  return {
    user_id: profileId,
    type: 'CONTENT_RELEASED',
    title: content.title,
    body: content.body,
    action_url: content.actionUrl,
    metadata: {
      dedupe_key: dedupeKey,
      source_type: content.sourceType,
      source_id: content.sourceId,
      ...(content.examType ? { exam_type: content.examType } : {}),
      ...(content.subject ? { subject: content.subject } : {}),
    },
  };
}
