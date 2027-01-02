import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInviteLink,
  createInviteMessage,
  normalizeInvitePhone,
  createWhatsAppInviteUrl,
  createSmsInviteUrl,
} from '../lib/invites/invite-utils.mjs';

test('creates a canonical SBA invitation link with a source marker', () => {
  const url = createInviteLink('https://shineybrainacademy.com.ng');
  assert.equal(url, 'https://shineybrainacademy.com.ng/?utm_source=student_invite&utm_medium=share');
});

test('does not preserve a preview or untrusted host in the invitation link', () => {
  const url = createInviteLink('https://preview.example.test');
  assert.equal(new URL(url).hostname, 'shineybrainacademy.com.ng');
});

test('builds a short invitation message containing the link', () => {
  const message = createInviteMessage('https://shineybrainacademy.com.ng/?utm_source=student_invite');
  assert.match(message, /Shiney Brain Academy/);
  assert.match(message, /https:\/\/shineybrainacademy\.com\.ng/);
});

test('normalizes Nigerian local phone numbers for WhatsApp', () => {
  assert.equal(normalizeInvitePhone('0803 123 4567'), '2348031234567');
  assert.equal(normalizeInvitePhone('+234 803 123 4567'), '2348031234567');
});

test('rejects phone numbers that are too short or contain no digits', () => {
  assert.equal(normalizeInvitePhone('12345'), null);
  assert.equal(normalizeInvitePhone('letters only'), null);
});

test('creates WhatsApp and SMS links for valid selected contacts', () => {
  const message = 'Join SBA today';
  assert.equal(
    createWhatsAppInviteUrl('08031234567', message),
    'https://wa.me/2348031234567?text=Join%20SBA%20today'
  );
  assert.equal(
    createSmsInviteUrl('+2348031234567', message),
    'sms:+2348031234567?body=Join%20SBA%20today'
  );
});

test('returns no contact-specific link for invalid phone numbers', () => {
  assert.equal(createWhatsAppInviteUrl('12345', 'Join SBA'), null);
  assert.equal(createSmsInviteUrl('12345', 'Join SBA'), null);
});
