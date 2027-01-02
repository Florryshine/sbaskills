export const SBA_INVITE_ORIGIN = 'https://shineybrainacademy.com.ng';

export function createInviteLink() {
  const url = new URL('/', SBA_INVITE_ORIGIN);
  url.searchParams.set('utm_source', 'student_invite');
  url.searchParams.set('utm_medium', 'share');
  return url.toString();
}

export function createInviteMessage(link = createInviteLink()) {
  return `Join me on Shiney Brain Academy (SBA) — prepare for JAMB, WAEC and other exams with learning resources, practice and a student community. Create your free account here: ${link}`;
}

export function normalizeInvitePhone(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  let digits = raw.replace(/\\D/g, '');
  if (raw.startsWith('+')) {
    // Keep the explicit international country code.
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = `234${digits.slice(1)}`;
  } else if (digits.length === 10) {
    digits = `234${digits}`;
  }

  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export function createWhatsAppInviteUrl(phone, message) {
  const normalized = normalizeInvitePhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function createSmsInviteUrl(phone, message) {
  const normalized = normalizeInvitePhone(phone);
  if (!normalized) return null;
  return `sms:+${normalized}?body=${encodeURIComponent(message)}`;
}
