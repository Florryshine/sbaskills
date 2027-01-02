export const SOCIAL_AUTOPILOT_SLOTS = [
  { hour: 0, format: 'question_of_the_day' },
  { hour: 9, format: 'notebook' },
  { hour: 16, format: 'graphic' },
  { hour: 18, format: 'carousel' },
];

const TIME_ZONE = 'Africa/Lagos';

function lagosDateParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}

function slotTimestamp(dateParts, hour) {
  // Africa/Lagos is UTC+1 and does not observe daylight saving time.
  return new Date(Date.UTC(Number(dateParts.year), Number(dateParts.month) - 1, Number(dateParts.day), hour - 1));
}

export function getDueSocialAutopilotSlots(now = new Date(), graceMinutes = 20) {
  const today = lagosDateParts(now);
  const yesterdayDate = new Date(Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day) - 1));
  const yesterday = {
    year: String(yesterdayDate.getUTCFullYear()),
    month: String(yesterdayDate.getUTCMonth() + 1).padStart(2, '0'),
    day: String(yesterdayDate.getUTCDate()).padStart(2, '0'),
  };
  const due = [];
  for (const dateParts of [yesterday, today]) {
    const localDate = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
    for (const slot of SOCIAL_AUTOPILOT_SLOTS) {
      const scheduledAt = slotTimestamp(dateParts, slot.hour);
      const age = now.getTime() - scheduledAt.getTime();
      if (age >= 0 && age <= graceMinutes * 60 * 1000) {
        due.push({
          slotKey: `${localDate}T${String(slot.hour).padStart(2, '0')}:00:00+01:00`,
          localDate,
          hour: slot.hour,
          format: slot.format,
          scheduledAt: scheduledAt.toISOString(),
        });
      }
    }
  }
  return due;
}
