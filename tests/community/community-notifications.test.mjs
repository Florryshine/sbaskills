// Notification fan-out: chunked, idempotent jobs writing student_notifications.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asService, asAdmin, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const students = [];
  for (let i = 0; i < 7; i += 1) students.push(await createUser(db, { name: `Student ${i}` }));
  const general = (await asAdmin(db, (d) => d.query(`select id from public.communities where slug = 'general'`))).rows[0];
  // everyone joined automatically; vary preferences
  await asAdmin(db, (d) => d.query(`update public.community_members set notify_live = false where community_id = $1 and user_id = $2`, [general.id, students[0]]));
  await asAdmin(db, (d) => d.query(`update public.community_members set notify_level = 'none' where community_id = $1 and user_id = $2`, [general.id, students[1]]));
  return { db, students, general };
}

const payload = (extra = {}) => JSON.stringify({
  type: 'COMMUNITY_ANNOUNCEMENT', title: 'New announcement', body: 'Mock exam Friday', action_url: '/community/general',
  dedupe_key: 'announcement:42', metadata: { community_id: 'x' }, ...extra,
});

test('jobs are service-role only, chunked and idempotent', async () => {
  const { db, students, general } = await setup();
  const jobId = await asService(db, (d) => d.query(`select public.community_notification_job_create('announcement', $1, $2::jsonb) as id`, [general.id, payload()])).then((r) => r.rows[0].id);
  const job = await asService(db, (d) => d.query(`select total_count, status from public.community_notification_jobs where id = $1`, [jobId]));
  assert.equal(job.rows[0].total_count, 7);
  assert.equal(job.rows[0].status, 'queued');

  const first = await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 2) as r`, [jobId])).then((r) => r.rows[0].r);
  assert.equal(first.status, 'done');
  assert.equal(first.processed, 7, 'all members notified across chunks');
  const rows = await asAdmin(db, (d) => d.query(`select user_id, type, title, metadata->>'dedupe_key' as k from public.student_notifications where type = 'COMMUNITY_ANNOUNCEMENT'`));
  assert.equal(rows.rows.length, 7);
  assert.ok(rows.rows.every((r) => r.k === 'announcement:42'));

  // re-processing the same job never duplicates rows
  const again = await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 2) as r`, [jobId])).then((r) => r.rows[0].r);
  assert.equal(again.processed, 7);
  const jobId2 = await asService(db, (d) => d.query(`select public.community_notification_job_create('announcement', $1, $2::jsonb) as id`, [general.id, payload()])).then((r) => r.rows[0].id);
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 2)`, [jobId2]));
  const count = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.student_notifications`));
  assert.equal(count.rows[0].n, 7, 'a second job with the same dedupe key inserts nothing');
});

test('live reminders honour notify_live; "all" level honours notify_level', async () => {
  const { db, students, general } = await setup();
  const liveJob = await asService(db, (d) => d.query(`select public.community_notification_job_create('live_reminder', $1, $2::jsonb) as id`, [general.id, payload({ notify_filter: 'live', dedupe_key: 'live:1', type: 'LIVE_SESSION' })])).then((r) => r.rows[0].id);
  const liveTotal = await asService(db, (d) => d.query(`select total_count from public.community_notification_jobs where id = $1`, [liveJob]));
  assert.equal(liveTotal.rows[0].total_count, 6, 'one member opted out of live reminders');
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 100)`, [liveJob]));
  const liveRows = await asAdmin(db, (d) => d.query(`select user_id from public.student_notifications where type = 'LIVE_SESSION'`));
  assert.equal(liveRows.rows.length, 6);
  assert.ok(!liveRows.rows.some((r) => r.user_id === students[0]));

  const allJob = await asService(db, (d) => d.query(`select public.community_notification_job_create('announcement', $1, $2::jsonb) as id`, [general.id, payload({ notify_filter: 'all_level', dedupe_key: 'all:1', type: 'COMMUNITY_POST' })])).then((r) => r.rows[0].id);
  const allTotal = await asService(db, (d) => d.query(`select total_count from public.community_notification_jobs where id = $1`, [allJob]));
  assert.equal(allTotal.rows[0].total_count, 0, 'nobody chose notify_level = all');
  const result = await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 100) as r`, [allJob])).then((r) => r.rows[0].r);
  assert.equal(result.status, 'done');
});

test('students can read and mark their own notifications but never insert', async () => {
  const { db, students, general } = await setup();
  const jobId = await asService(db, (d) => d.query(`select public.community_notification_job_create('announcement', $1, $2::jsonb) as id`, [general.id, payload()])).then((r) => r.rows[0].id);
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 100)`, [jobId]));
  const mine = await asUser(db, students[2], (d) => d.query(`select * from public.student_notifications`));
  assert.equal(mine.rows.length, 1);
  await asUser(db, students[2], (d) => d.query(`update public.student_notifications set read_at = now()`));
  const unread = await asUser(db, students[2], (d) => d.query(`select count(*)::int as n from public.student_notifications where read_at is null`));
  assert.equal(unread.rows[0].n, 0);
  await asUser(db, students[2], (d) => expectError(d, `insert into public.student_notifications (user_id, type, title, body) values ($1, 'X', 't', 'b')`, [students[3]], ['42501']));
});

// ---------------------------------------------------------------------------
// Direct-notification path: "nothing" preference and cross-community scope.
// ---------------------------------------------------------------------------
test('direct mentions still highlight but stay silent for members who chose "nothing"', async () => {
  const { db, students, general } = await setup();
  const sender = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  // students[1] has notify_level = 'none' (set in setup).
  const resolved = await asUser(db, sender, (d) =>
    d.query(`select * from public.community_resolve_notify_targets($1, $2, null, null, $3::uuid[])`,
      [general.id, sender, [students[1], students[2]]]));
  const [row] = resolved.rows;
  assert.ok(row.mention_ids.includes(students[1]), 'the mention row still exists (rendering)');
  assert.ok(!row.notify_ids.includes(students[1]), 'but no notification for a "nothing" member');
  assert.ok(row.notify_ids.includes(students[2]), 'other mentioned members are notified');
});

test('thread follows are community-scoped: a forged cross-community follow cannot eavesdrop', async () => {
  const { db, students, general } = await setup();
  const attacker = await createUser(db, { name: 'Eve Member' });
  const victim = await createUser(db, { name: 'Victim Val', role: 'tutor' });
  // mathematics exists in the seed; the attacker is a member of general only.
  const mathsId = (await asAdmin(db, (d) => d.query(`select id from public.communities where slug = 'mathematics'`))).rows[0].id;
  const mathsGeneral = (await asAdmin(db, (d) => d.query(`select id from public.community_channels where community_id = $1 and slug = 'general'`, [mathsId]))).rows[0].id;
  const secret = await asUser(db, victim, (d) =>
    d.query(`select public.community_send_message($1, 'secret maths root', '[]'::jsonb) as r`, [mathsGeneral]));
  const rootId = secret.rows[0].r.message.id;

  // The policy must refuse to store a follow that mixes communities.
  await asUser(db, attacker, (d) =>
    expectError(d, `insert into public.community_thread_follows (community_id, user_id, message_id) values ($1, $2, $3)`,
      [general.id, attacker, rootId], ['42501']));

  // Defense in depth: even a forged row that predates the fix (seeded with
  // admin rights) must not receive notifications from the other community.
  await asAdmin(db, (d) =>
    d.query(`insert into public.community_thread_follows (community_id, user_id, message_id) values ($1, $2, $3)`,
      [general.id, attacker, rootId]));
  const reply = await asUser(db, victim, (d) =>
    d.query(`select public.community_send_message($1, 'secret maths reply', '[]'::jsonb, $2) as r`, [mathsGeneral, rootId]));
  assert.deepEqual(reply.rows[0].r.notify_user_ids, [], 'the forged follower is not notified');
  void students;
});
