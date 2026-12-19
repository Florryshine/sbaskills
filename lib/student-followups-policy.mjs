export function shouldSendFollowup(profile, preferenceKey = 'daily_reminder') {
  if (!profile || profile.role !== 'student' || profile.is_active === false) return false;
  const preferences = profile.notification_preferences || {};
  return preferences[preferenceKey] !== false;
}

export function buildFollowupNotification({ userId, type, title, body, actionUrl, dedupeKey, metadata = {} }) {
  return {
    user_id: userId,
    type,
    title,
    body,
    action_url: actionUrl,
    metadata: { ...metadata, dedupe_key: dedupeKey },
  };
}

export function getNigeriaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getWeeklyBucket(date = new Date()) {
  const localDate = getNigeriaDateKey(date);
  // Use UTC only as a calendar container after deriving the Nigeria date.
  // Applying +01:00 here shifts local midnight into the previous UTC day and
  // incorrectly assigns Monday to the prior week's bucket.
  const day = new Date(`${localDate}T00:00:00Z`);
  const mondayOffset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - mondayOffset);
  return day.toISOString().slice(0, 10);
}
