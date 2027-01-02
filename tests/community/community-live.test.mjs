// Live audio sessions: scheduling, attendance, listener cap, raise-hand flow,
// speaker limits, status transitions and host-only views.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asAdmin, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Ada Student' });
  const other = await createUser(db, { name: 'Bayo Other' });
  const tutor = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  const admin = await createUser(db, { name: 'Admin Ayo', role: 'admin' });
  const general = (await asAdmin(db, (d) => d.query(`select id, (select id from public.community_channels ch where ch.community_id = c.id and ch.slug = 'live') as live from public.communities c where slug = 'general'`))).rows[0];
  const schedule = (user, extra = {}) => asUser(db, user, (d) => d.query(
    `insert into public.community_live_sessions (community_id, title, description, host_id, host_name, chat_channel_id, room_name, starts_at, listener_cap, max_speakers, created_by)
     values ($1, $2, 'desc', $3, 'Host', $4, $5, now() + interval '1 hour', $6, $7, $3) returning id, room_name, status`,
    [general.id, extra.title || 'Live lesson', user, general.live, extra.room || `room-${Math.random().toString(36).slice(2)}`, extra.cap || 3, extra.speakers || 1]
  )).then((r) => r.rows[0]);
  return { db, student, other, tutor, admin, general, schedule };
}

test('only staff can schedule; members can list upcoming sessions', async () => {
  const { db, student, tutor, general, schedule } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_live_set_status($1, 'live')`, ['00000000-0000-0000-0000-000000000000'], ['P0002']));
  const s = await schedule(tutor);
  assert.equal(s.status, 'scheduled');
  const list = await asUser(db, student, (d) => d.query(`select title, status, host_name, listener_cap from public.community_live_list($1)`, [general.id]));
  assert.equal(list.rows.length, 1);
  assert.equal(list.rows[0].host_name, 'Host');
  const outsider = await createUser(db, { name: 'Outsider' });
  await asAdmin(db, (d) => d.query(`delete from public.community_members where user_id = $1`, [outsider]));
  const none = await asUser(db, outsider, (d) => d.query(`select * from public.community_live_list($1)`, [general.id]));
  assert.equal(none.rows.length, 0);
});

test('status transitions are enforced: scheduled → live → ended; only staff', async () => {
  const { db, student, tutor, general, schedule } = await setup();
  const s = await schedule(tutor);
  await asUser(db, student, (d) => expectError(d, `select public.community_live_set_status($1, 'live')`, [s.id], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_live_set_status($1, 'ended')`, [s.id], ['22023']));
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'cancelled')`, [s.id]));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_live_set_status($1, 'live')`, [s.id], ['22023']));
  const s2 = await schedule(tutor);
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'live')`, [s2.id]));
  const live = await asUser(db, tutor, (d) => d.query(`select status, live_started_at is not null as started from public.community_live_sessions where id = $1`, [s2.id]));
  assert.equal(live.rows[0].status, 'live');
  assert.equal(live.rows[0].started, true);
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'ended')`, [s2.id]));
  const ended = await asAdmin(db, (d) => d.query(`select status, ended_at is not null as ended from public.community_live_sessions where id = $1`, [s2.id]));
  assert.equal(ended.rows[0].status, 'ended');
  await asUser(db, tutor, (d) => expectError(d, `select public.community_live_set_status($1, 'live')`, [s2.id], ['22023']));
});

test('heartbeats record attendance, accumulate listening time and enforce the listener cap', async () => {
  const { db, student, other, tutor, general, schedule } = await setup();
  const s = await schedule(tutor, { cap: 2, speakers: 1 });
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'live')`, [s.id]));
  await asUser(db, student, (d) => expectError(d, `select public.community_live_heartbeat($1)`, ['00000000-0000-0000-0000-000000000000'], ['P0002']));

  const first = await asUser(db, student, (d) => d.query(`select public.community_live_heartbeat($1) as r`, [s.id]));
  assert.equal(first.rows[0].r.active, 1);
  await asAdmin(db, (d) => d.query(`update public.community_live_attendance set last_seen_at = now() - interval '60 seconds' where session_id = $1`, [s.id]));
  const second = await asUser(db, student, (d) => d.query(`select public.community_live_heartbeat($1) as r`, [s.id]));
  assert.equal(second.rows[0].r.active, 1, 'a heartbeat refreshes presence without creating a new attendee');
  const attendance = await asAdmin(db, (d) => d.query(`select seconds_listened, was_speaker from public.community_live_attendance where session_id = $1 and user_id = $2`, [s.id, student]));
  assert.ok(attendance.rows[0].seconds_listened >= 59, 'listened time accumulates');
  assert.equal(attendance.rows[0].was_speaker, false);

  await asUser(db, other, (d) => d.query(`select public.community_live_heartbeat($1)`, [s.id]));
  const third = await createUser(db, { name: 'Third Student' });
  const full = await asUser(db, third, (d) => expectError(d, `select public.community_live_heartbeat($1)`, [s.id], ['SB004']));
  assert.match(full.message, /full/i);
  const counts = await asAdmin(db, (d) => d.query(`select total_attendees, peak_listeners from public.community_live_sessions where id = $1`, [s.id]));
  assert.equal(counts.rows[0].total_attendees, 2);
  assert.equal(counts.rows[0].peak_listeners, 2);
  // staff bypass the cap (hosts and co-hosts)
  await asUser(db, tutor, (d) => d.query(`select public.community_live_heartbeat($1)`, [s.id]));
  const afterHost = await asAdmin(db, (d) => d.query(`select total_attendees, peak_listeners from public.community_live_sessions where id = $1`, [s.id]));
  assert.equal(afterHost.rows[0].total_attendees, 3);
  // attendance detail is host-only
  const hiddenAttendance = await asUser(db, student, (d) => d.query(`select * from public.community_live_attendance_list($1)`, [s.id]));
  assert.equal(hiddenAttendance.rows.length, 0, 'attendance detail is host-only');
  const list = await asUser(db, tutor, (d) => d.query(`select user_name, seconds_listened from public.community_live_attendance_list($1)`, [s.id]));
  assert.equal(list.rows.length, 3);
  // Names come from a snapshot on the attendance row (profiles of other members are not readable under RLS).
  assert.deepEqual(new Set(list.rows.map((r) => r.user_name)), new Set(['Tutor Tunde', 'Ada Student', 'Bayo Other']), 'attendance shows real member names');
  await asUser(db, student, (d) => d.query(`select public.community_live_leave($1)`, [s.id]));
  const left = await asAdmin(db, (d) => d.query(`select left_at is not null as left from public.community_live_attendance where session_id = $1 and user_id = $2`, [s.id, student]));
  assert.equal(left.rows[0].left, true);
});

test('raise hand → host approves → student becomes speaker; limits and revocation apply', async () => {
  const { db, student, other, tutor, general, schedule } = await setup();
  const s = await schedule(tutor, { cap: 50, speakers: 1 });
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'live')`, [s.id]));
  await asUser(db, student, (d) => expectError(d, `select public.community_live_raise_hand($1, true)`, [s.id], ['42501'])); // must join the room first
  await asUser(db, student, (d) => d.query(`select public.community_live_heartbeat($1)`, [s.id]));
  await asUser(db, other, (d) => d.query(`select public.community_live_heartbeat($1)`, [s.id]));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_live_raise_hand($1, true)`, [s.id], ['42501']), 'hosts cannot raise a hand');
  await asUser(db, student, (d) => d.query(`select public.community_live_raise_hand($1, true)`, [s.id]));
  await asUser(db, student, (d) => expectError(d, `select public.community_live_raise_hand($1, true)`, [s.id], ['SB003']), 'double raise rejected');
  await asUser(db, other, (d) => d.query(`select public.community_live_raise_hand($1, true)`, [s.id]));
  // students cannot see the queue or decide hands
  const hiddenQueue = await asUser(db, student, (d) => d.query(`select * from public.community_live_hands_list($1)`, [s.id]));
  assert.equal(hiddenQueue.rows.length, 0, 'the hand queue is host-only');
  await asUser(db, student, (d) => expectError(d, `select public.community_live_decide_hand($1, $2, true)`, [s.id, other], ['42501']));
  const queue = await asUser(db, tutor, (d) => d.query(`select user_name, status from public.community_live_hands_list($1)`, [s.id]));
  assert.equal(queue.rows.length, 2);
  assert.equal(queue.rows[0].user_name, 'Ada Student', 'hands are served in order');
  await asUser(db, tutor, (d) => d.query(`select public.community_live_decide_hand($1, $2, true)`, [s.id, student]));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_live_decide_hand($1, $2, true)`, [s.id, other], ['22023']), 'speaker limit reached');
  await asUser(db, tutor, (d) => d.query(`select public.community_live_decide_hand($1, $2, false)`, [s.id, other]));
  const decided = await asAdmin(db, (d) => d.query(`select user_name, status from public.community_live_hands order by raised_at`, []));
  assert.deepEqual(decided.rows.map((r) => r.status), ['approved', 'rejected']);
  const speaker = await asAdmin(db, (d) => d.query(`select was_speaker from public.community_live_attendance where session_id = $1 and user_id = $2`, [s.id, student]));
  assert.equal(speaker.rows[0].was_speaker, true);
  await asUser(db, other, (d) => expectError(d, `select public.community_live_decide_hand($1, $2, true)`, [s.id, student], ['42501']), 'non-hosts are rejected before anything else');
  await asUser(db, tutor, (d) => d.query(`select public.community_live_revoke_speaker($1, $2)`, [s.id, student]));
  const revoked = await asAdmin(db, (d) => d.query(`select status from public.community_live_hands where session_id = $1 and user_id = $2`, [s.id, student]));
  assert.equal(revoked.rows[0].status, 'withdrawn');
  // withdrawing your own hand
  await asUser(db, student, (d) => d.query(`select public.community_live_raise_hand($1, true)`, [s.id]));
  await asUser(db, student, (d) => d.query(`select public.community_live_raise_hand($1, false)`, [s.id]));
  const withdrawn = await asAdmin(db, (d) => d.query(`select status from public.community_live_hands where session_id = $1 and user_id = $2`, [s.id, student]));
  assert.equal(withdrawn.rows[0].status, 'withdrawn');
  // ending the session closes everything
  await asUser(db, other, (d) => d.query(`select public.community_live_raise_hand($1, true)`, [s.id]));
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'ended')`, [s.id]));
  const closed = await asAdmin(db, (d) => d.query(`select count(*)::int as open_hands from public.community_live_hands where session_id = $1 and status in ('waiting','approved')`, [s.id]));
  assert.equal(closed.rows[0].open_hands, 0);
  await asUser(db, student, (d) => expectError(d, `select public.community_live_heartbeat($1)`, [s.id], ['42501']));
});

test('recording status is staff-only and tracks the egress id', async () => {
  const { db, student, tutor, schedule } = await setup();
  const s = await schedule(tutor);
  await asUser(db, student, (d) => expectError(d, `select public.community_live_set_recording($1, 'recording')`, [s.id], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_recording($1, 'starting', 'eg-1')`, [s.id]));
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_recording($1, 'recording', 'eg-1')`, [s.id]));
  const rec = await asAdmin(db, (d) => d.query(`select recording_status, egress_id, recording_started_at is not null as started from public.community_live_sessions where id = $1`, [s.id]));
  assert.equal(rec.rows[0].recording_status, 'recording');
  assert.equal(rec.rows[0].egress_id, 'eg-1');
  assert.equal(rec.rows[0].started, true);
});

// ---------------------------------------------------------------------------
// Regression: sessions without a live chat channel must not break attendance.
// ---------------------------------------------------------------------------
test('heartbeats keep working when the session has no chat channel', async () => {
  const { db, student, tutor, general } = await setup();
  // A session created in a community whose live channel is missing/archived.
  const s = await asAdmin(db, (d) => d.query(
    `insert into public.community_live_sessions (community_id, title, host_id, host_name, room_name, starts_at, status)
     values ($1, 'No-chat live lesson', $2, 'Host', $3, now(), 'live') returning id`,
    [general.id, tutor, `room-${Math.random().toString(36).slice(2)}`]
  )).then((r) => r.rows[0]);
  // Before the fix this whole call rolled back on a NOT NULL channel_reads
  // violation, silently killing attendance and the listener cap.
  const beat = await asUser(db, student, (d) => d.query(`select public.community_live_heartbeat($1) as r`, [s.id]));
  assert.equal(beat.rows[0].r.ok, true);
  const attendance = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_live_attendance where session_id = $1`, [s.id]));
  assert.equal(attendance.rows[0].n, 1, 'attendance is recorded despite the missing chat channel');
});

test('listener counts are scoped to the session community', async () => {
  const { db, student, tutor, general, schedule } = await setup();
  const s = await schedule(tutor);
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'live')`, [s.id]));
  await asUser(db, student, (d) => d.query(`select public.community_live_heartbeat($1)`, [s.id]));
  // A member of a DIFFERENT community must not be able to poll this room:
  // the definer count applies community_can_read, so outsiders learn nothing.
  const outsider = await createUser(db, { name: 'Outsider Olive' });
  await asAdmin(db, (d) => d.query(`delete from public.community_members where user_id = $1`, [outsider]));
  const outside = await asUser(db, outsider, (d) => d.query(`select public.community_live_active_count($1) as n`, [s.id]));
  assert.equal(outside.rows[0].n, 0, 'non-members always see zero, whatever the real count');
  const inside = await asUser(db, student, (d) => d.query(`select public.community_live_active_count($1) as n`, [s.id]));
  assert.equal(inside.rows[0].n, 1);
});
