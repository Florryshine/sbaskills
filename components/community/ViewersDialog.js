'use client';

import { useEffect, useState } from 'react';
import { api, describeError } from '@/lib/community/client';
import { Avatar, Modal, Spinner, fullTime, timeAgo } from './ui';

// Who viewed a message (tutors/administrators/moderators only — the database
// enforces this and students never see view data). For announcements the
// reliable audience is the community's active members, so members who have
// not viewed yet are listed too.
export function ViewersDialog({ open, messageId, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [showNonViewers, setShowNonViewers] = useState(false);

  useEffect(() => {
    if (!open || !messageId) return;
    setData(null); setError(null); setShowNonViewers(false);
    let active = true;
    api.get(`/api/community/messages/${messageId}/views`)
      .then((result) => { if (active) setData(result.viewers); })
      .catch((err) => { if (active) setError(describeError(err)); });
    return () => { active = false; };
  }, [open, messageId]);

  if (!open) return null;
  return (
    <Modal open={open} onClose={onClose} title="Who viewed this message" footer={(
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="min-h-[40px] rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">Close</button>
      </div>
    )}>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!data && !error && <div className="flex justify-center py-8"><Spinner /></div>}
      {data && (
        <div className="space-y-4 text-sm">
          <p className="text-slate-600">
            👁 <b>{data.viewer_count}</b> {data.viewer_count === 1 ? 'person has' : 'people have'} viewed this message
            {data.is_announcement && data.audience_count !== null && <> of <b>{data.audience_count}</b> members</>}.
          </p>
          <section aria-label="Viewers">
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">
              Viewed {data.viewers?.length >= 200 ? '(first 200)' : `(${data.viewers?.length || 0})`}
            </h3>
            {data.viewers?.length ? (
              <ul className="divide-y divide-slate-100">
                {data.viewers.map((viewer) => (
                  <li key={viewer.user_id} className="flex items-center gap-2.5 py-2">
                    <Avatar name={viewer.name} size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-800">{viewer.name}</span>
                      <span className="block text-xs text-slate-400" title={fullTime(viewer.viewed_at)}>{timeAgo(viewer.viewed_at)} ago</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-400">No one has viewed this message yet.</p>}
          </section>
          {data.is_announcement && (
            <section aria-label="Members who have not viewed yet">
              <button type="button" onClick={() => setShowNonViewers((v) => !v)} aria-expanded={showNonViewers} className="flex w-full items-center justify-between rounded-xl bg-amber-50 px-3 py-2.5 text-left font-semibold text-amber-800">
                <span>📣 Not yet viewed: {data.audience_count !== null ? Math.max(0, data.audience_count - data.viewer_count) : '—'}</span>
                <span aria-hidden="true">{showNonViewers ? '▲' : '▼'}</span>
              </button>
              {showNonViewers && (
                data.non_viewers?.length ? (
                  <>
                    <ul className="mt-1 divide-y divide-slate-100">
                      {data.non_viewers.map((member) => (
                        <li key={member.user_id} className="flex items-center gap-2.5 py-2">
                          <Avatar name={member.name} size={30} />
                          <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{member.name}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs text-slate-400">{data.non_viewers.length >= 200 ? 'Showing the first 200.' : 'Audience: every active member of this community.'}</p>
                  </>
                ) : <p className="mt-1 text-xs text-emerald-600">Everyone has viewed this announcement. 🎉</p>
              )}
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
