'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { timeAgo } from './ui';

// A poll inside a message. Members vote (or change their vote) while it is
// open; results appear according to the poll's visibility setting. Staff can
// close or reopen it.
export function PollCard({ poll, onChanged }) {
  const [selected, setSelected] = useState(poll.my_choices || []);
  const [busy, setBusy] = useState(false);
  const multiple = poll.max_choices > 1;
  const open = poll.status === 'open';
  const resultsVisible = poll.vote_counts !== null && poll.vote_counts !== undefined;
  const total = poll.total_votes || 0;
  const deadline = poll.closes_at ? new Date(poll.closes_at) : null;

  // A close/reopen or a broadcast replaces the poll object: resync the local
  // selection so the ballot reflects the state the server last returned.
  useEffect(() => { setSelected(poll.my_choices || []); }, [poll.id, poll.my_choices]);

  const toggle = (index) => {
    if (!open) return;
    setSelected((current) => {
      if (current.includes(index)) return current.filter((i) => i !== index);
      if (!multiple) return [index];
      if (current.length >= poll.max_choices) return current;
      return [...current, index];
    });
  };

  const vote = async () => {
    if (!selected.length) return;
    setBusy(true);
    try {
      const data = await api.post(`/api/community/polls/${poll.id}/vote`, { optionIds: selected });
      onChanged?.(data.poll);
      toast.success('Your vote was recorded.');
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status) => {
    setBusy(true);
    try {
      const data = await api.post(`/api/community/polls/${poll.id}/status`, { status });
      onChanged?.(data.poll);
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 w-full max-w-md rounded-2xl border border-slate-200 bg-slate-50 p-3" data-testid="poll-card">
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wide">
        <span aria-hidden="true">📊</span>
        <span className="text-slate-500">Poll</span>
        <span className={`rounded-full px-2 py-0.5 ${open ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>{open ? 'Open' : 'Closed'}</span>
        {open && deadline && <span className="text-slate-400">· closes {timeAgo(poll.closes_at)}</span>}
      </div>
      <p className="mt-1.5 text-[15px] font-bold text-slate-900">{poll.question}</p>

      <ul className="mt-2 space-y-1.5">
        {poll.options.map((option, index) => {
          const mine = (poll.my_choices || []).includes(index);
          const count = resultsVisible ? poll.vote_counts?.[String(index)] || 0 : 0;
          const percent = resultsVisible && total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <li key={index}>
              <button
                type="button"
                onClick={() => toggle(index)}
                disabled={!open || busy}
                aria-pressed={selected.includes(index)}
                className={`relative block w-full overflow-hidden rounded-xl border text-left transition ${!open ? 'cursor-default' : ''} ${selected.includes(index) ? 'border-brand-blue bg-white' : 'border-slate-200 bg-white hover:border-slate-300'}`}
              >
                {resultsVisible && <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-blue-100" style={{ width: `${percent}%` }} />}
                <span className="relative flex items-center gap-2 px-3 py-2 text-sm text-slate-800">
                  {open && <span aria-hidden="true" className={`flex h-4 w-4 shrink-0 items-center justify-center ${multiple ? 'rounded-sm' : 'rounded-full'} border ${selected.includes(index) ? 'border-brand-blue bg-brand-blue text-white' : 'border-slate-300 bg-white'}`}>{selected.includes(index) ? '✓' : ''}</span>}
                  <span className="min-w-0 flex-1 break-words">{option}</span>
                  {resultsVisible && <span className="shrink-0 text-xs font-semibold text-slate-500">{percent}%</span>}
                  {mine && <span className="shrink-0 rounded-full bg-brand-blue px-1.5 py-0.5 text-[10px] font-bold text-white">Your vote</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{total} {total === 1 ? 'vote' : 'votes'}</span>
        {!resultsVisible && <span>· {poll.results_visibility === 'when_closed' ? 'Results appear when the poll is closed' : 'Results appear after you vote'}</span>}
        {open && (
          <button type="button" onClick={vote} disabled={busy || !selected.length} className="ml-auto min-h-[40px] rounded-full bg-brand-blue px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
            {busy ? 'Saving…' : poll.has_voted ? 'Update vote' : 'Vote'}
          </button>
        )}
        {poll.can_manage && (
          <button type="button" onClick={() => setStatus(open ? 'closed' : 'open')} disabled={busy} className={`${open ? 'ml-0' : 'ml-auto'} min-h-[40px] rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50`}>
            {open ? 'Close poll' : 'Reopen poll'}
          </button>
        )}
      </div>
    </div>
  );
}
