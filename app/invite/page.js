'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  createInviteLink,
  createInviteMessage,
  createWhatsAppInviteUrl,
  createSmsInviteUrl,
} from '@/lib/invites/invite-utils.mjs';

export default function InviteFriendsPage() {
  const [contacts, setContacts] = useState([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const inviteLink = useMemo(() => createInviteLink(), []);
  const inviteMessage = useMemo(() => createInviteMessage(inviteLink), [inviteLink]);
  const supportsContactPicker = typeof navigator !== 'undefined' && Boolean(navigator.contacts?.select);

  async function chooseContacts() {
    if (!navigator.contacts?.select) {
      setStatus('Your browser cannot open the contact picker. Use Share invite or copy the link below.');
      return;
    }
    setBusy(true);
    setStatus('');
    try {
      const selected = await navigator.contacts.select(['name', 'tel'], { multiple: true });
      const next = selected.flatMap((contact, index) => {
        const numbers = Array.isArray(contact.tel) ? contact.tel : [];
        return numbers.map((phone, phoneIndex) => ({
          id: `${index}-${phoneIndex}-${phone}`,
          name: Array.isArray(contact.name) ? contact.name[0] : 'Contact',
          phone,
        }));
      });
      setContacts(next);
      setStatus(next.length ? `${next.length} phone number(s) selected. Choose how to invite each person.` : 'No phone numbers were selected.');
    } catch (error) {
      if (error?.name !== 'AbortError') setStatus('Could not access contacts. You can still share the invite link manually.');
    } finally {
      setBusy(false);
    }
  }

  async function shareInvite() {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Join Shiney Brain Academy', text: inviteMessage, url: inviteLink });
      } else {
        await navigator.clipboard.writeText(inviteMessage);
        setStatus('Invite message copied. Paste it into WhatsApp, SMS or any chat.');
      }
    } catch (error) {
      if (error?.name !== 'AbortError') setStatus('Sharing was unavailable. Copy the invitation link instead.');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setStatus('SBA invitation link copied.');
    } catch {
      setStatus(`Copy this link: ${inviteLink}`);
    }
  }

  const whatsappAll = `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`;
  const smsAll = `sms:?body=${encodeURIComponent(inviteMessage)}`;

  return (
    <main className="mx-auto min-h-[75vh] max-w-3xl px-4 py-8 sm:py-12">
      <Link href="/" className="text-sm font-semibold text-brand-blue hover:underline">← Back to SBA</Link>
      <section className="mt-4 overflow-hidden rounded-3xl bg-brand-blue p-6 text-white shadow-lg sm:p-9">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-yellow">Grow the SBA community</p>
        <h1 className="mt-3 text-3xl font-black sm:text-4xl">Invite your friends</h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100">
          Help more students discover better exam preparation, learning resources and the Shiney Brain Academy community.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button onClick={shareInvite} className="rounded-full bg-brand-yellow px-5 py-3 text-sm font-extrabold text-brand-dark hover:brightness-95">Share invite</button>
          <button onClick={copyLink} className="rounded-full border border-white/40 px-5 py-3 text-sm font-bold text-white hover:bg-white/10">Copy invite link</button>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-brand-blue">Invite from your phone contacts</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          On supported Android browsers, choose the contacts you want to invite. SBA only reads the contacts you select; their names and phone numbers are not uploaded or stored by this feature.
        </p>
        <button
          type="button"
          onClick={chooseContacts}
          disabled={busy || !supportsContactPicker}
          className="mt-4 rounded-xl bg-brand-blue px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Opening contacts…' : supportsContactPicker ? 'Choose contacts' : 'Contact picker not supported on this browser'}
        </button>
        {!supportsContactPicker && <p className="mt-2 text-xs text-slate-500">Use Share invite, WhatsApp or Copy invite link instead. Contact picker support depends on the browser and device.</p>}

        {contacts.length > 0 && (
          <div className="mt-5 space-y-3">
            {contacts.map((contact) => {
              const whatsappUrl = createWhatsAppInviteUrl(contact.phone, inviteMessage);
              const smsUrl = createSmsInviteUrl(contact.phone, inviteMessage);
              return (
                <div key={contact.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-800">{contact.name || 'Contact'}</p>
                    <p className="text-xs text-slate-500">{contact.phone}</p>
                  </div>
                  <div className="flex gap-2">
                    {whatsappUrl ? <a href={whatsappUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-green-600 px-3 py-2 text-xs font-bold text-white">WhatsApp</a> : <span className="text-xs text-red-600">Invalid number</span>}
                    {smsUrl && <a href={smsUrl} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700">SMS</a>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-brand-blue">Or invite through an app</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <a href={whatsappAll} target="_blank" rel="noreferrer" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-bold text-green-800">WhatsApp →</a>
          <a href={smsAll} className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm font-bold text-blue-800">SMS →</a>
        </div>
        <div className="mt-4 break-all rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{inviteLink}</div>
      </section>

      {status && <p role="status" className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">{status}</p>}
      <p className="mt-5 text-xs leading-5 text-slate-400">Invitations open your chosen sharing app. SBA does not send messages automatically, and no contact is invited without your action.</p>
    </main>
  );
}
