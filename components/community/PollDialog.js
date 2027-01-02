'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { COMMUNITY_LIMITS } from '@/lib/community/shared';
import { Modal } from './ui';

// Tutors/admins: create a poll. Posts to the channel as a normal message that
// carries the poll, so it shows up in the timeline like any other post.
export function PollDialog({ open, onClose, channel, onCreated }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const [visibility, setVisibility] = useState('after_vote');
  const [closesAt, setClosesAt] = useState('');
  const [busy, setBusy] = useState(false);

  const clean = options.map((o) => o.trim()).filter(Boolean);
  const valid = question.trim().length >= COMMUNITY_LIMITS.pollQuestionMinLength && clean.length >= COMMUNITY_LIMITS.pollOptionsMin && new Set(clean.map((o) => o.toLowerCase())).size === clean.length;

  const submit = async () => {
    setBusy(true);
    try {
      const data = await api.post(`/api/community/channels/${channel.id}/polls`, {
        question,
        options: clean,
        maxChoices: multiple ? clean.length : 1,
        resultsVisibility: visibility,
        // datetime-local values carry no timezone: converting here (in the
        // tutor's browser) keeps the deadline at the picked wall-clock time.
        closesAt: closesAt ? new Date(closesAt).toISOString() : null,
      });
      toast.success('Poll posted.');
      onCreated?.(data);
      onClose();
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const setOption = (index, value) => setOptions((current) => current.map((o, i) => (i === index ? value : o)));
  const toLocalInput = (date) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const minClose = toLocalInput(new Date(Date.now() + (COMMUNITY_LIMITS.pollClosesMinMinutes + 1) * 60 * 1000));

  return (
    <Modal open={open} onClose={onClose} title="Create a poll" footer={(
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
        <button type="button" onClick={submit} disabled={busy || !valid} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Posting…' : 'Post poll'}</button>
      </div>
    )}>
      <div className="space-y-3 text-sm">
        <label className="block">
          <span className="font-semibold text-slate-800">Question</span>
          <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={COMMUNITY_LIMITS.pollQuestionMaxLength} placeholder="Which topic should we revise next?" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-brand-blue focus:outline-none" />
        </label>
        <div>
          <span className="font-semibold text-slate-800">Options</span>
          <ul className="mt-1 space-y-1.5">
            {options.map((option, index) => (
              <li key={index} className="flex gap-2">
                <input value={option} onChange={(event) => setOption(index, event.target.value)} maxLength={COMMUNITY_LIMITS.pollOptionMaxLength} placeholder={`Option ${index + 1}`} aria-label={`Option ${index + 1}`} className="w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-brand-blue focus:outline-none" />
                {options.length > COMMUNITY_LIMITS.pollOptionsMin && <button type="button" onClick={() => setOptions((current) => current.filter((_, i) => i !== index))} aria-label={`Remove option ${index + 1}`} className="rounded-full px-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">✕</button>}
              </li>
            ))}
          </ul>
          {options.length < COMMUNITY_LIMITS.pollOptionsMax && <button type="button" onClick={() => setOptions((current) => [...current, ''])} className="mt-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">+ Add option</button>}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-slate-700">
          <input type="checkbox" checked={multiple} onChange={(event) => setMultiple(event.target.checked)} className="accent-brand-blue" />
          Voters can choose more than one option
        </label>
        <label className="block">
          <span className="font-semibold text-slate-800">Show results</span>
          <select value={visibility} onChange={(event) => setVisibility(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 focus:border-brand-blue focus:outline-none">
            <option value="after_vote">After someone votes (recommended)</option>
            <option value="always">Immediately</option>
            <option value="when_closed">Only when the poll is closed</option>
          </select>
        </label>
        <label className="block">
          <span className="font-semibold text-slate-800">Close automatically <span className="font-normal text-slate-400">(optional)</span></span>
          <input type="datetime-local" value={closesAt} min={minClose} onChange={(event) => setClosesAt(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-brand-blue focus:outline-none" />
        </label>
        <p className="text-xs text-slate-400">Only tutors and administrators can create polls. Members get one vote each and can change it while the poll is open.</p>
      </div>
    </Modal>
  );
}
