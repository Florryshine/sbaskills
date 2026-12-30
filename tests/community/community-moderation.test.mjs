// Moderation: roles, mutes, bans, audit trail, notification preferences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asAdmin, asService, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Ada Student' });
  const other = await createUser(db, { name: 'Bayo Other' });
  const moderator = await createUser(db, { name: 'Mod Moda' });
  const tutor = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  const admin = await createUser(db, { name: 'Admin Ayo', role: 'admin' });
  const general = (await asAdmin(db, (d) => d.query(`select id, (select id from public.community_channels ch where ch.community_id = c.id and ch.slug = 'general') as gc from public.communities c where slug = 'general'`))).rows[0];
  await asUser(db, tutor, (d) => d.query(`select public.community_member_set_role($1, $2, 'moderator')`, [general.id, moderator]));
  const send = (user, content) => asUser(db, user, (d) => d.query(`select public.community_send_message($1, $2) as r`, [general.gc, content])).then((r) => r.rows[0].r);
  return { db, student, other, moderator, tutor, admin, general, send };
}

test('only staff can promote moderators; moderators cannot promote or change other moderators', async () => {
  const { db, student, other, moderator, tutor, general } = await setup();
  const role = await asUser(db, moderator, (d) => d.query(`select public.community_role($1) as r`, [general.id]));
  assert.equal(role.rows[0].r, 'moderator');
  await asUser(db, student, (d) => expectError(d, `select public.community_member_set_role($1, $2, 'moderator')`, [general.id, other], ['42501']));
  await asUser(db, moderator, (d) => expectError(d, `select public.community_member_set_role($1, $2, 'moderator')`, [general.id, other], ['42501']));
  await asUser(db, moderator, (d) => expectError(d, `select public.community_member_set_role($1, $2, 'member')`, [general.id, moderator], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_member_set_role($1, $2, 'owner')`, [general.id, other], ['22023']));
  await asUser(db, tutor, (d) => d.query(`select public.community_member_set_role($1, $2, 'moderator')`, [general.id, other]));
  await asUser(db, tutor, (d) => d.query(`select public.community_member_set_role($1, $2, 'member')`, [general.id, other]));
  const audit = await asAdmin(db, (d) => d.query(`select action, target_user_id from public.community_mod_actions where action = 'set_role'`));
  assert.equal(audit.rows.length, 3, 'setup promotion + two changes in this test');
});

test('mutes stop posting, respect moderator limits, expire automatically and are audited', async () => {
  const { db, student, other, moderator, tutor, general, send } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_mute_member($1, $2, 10)`, [general.id, other], ['42501']));
  await asUser(db, moderator, (d) => expectError(d, `select public.community_mute_member($1, $2, 10081)`, [general.id, other], ['22023']));
  await asUser(db, moderator, (d) => expectError(d, `select public.community_mute_member($1, $2, 0)`, [general.id, other], ['22023']));
  await asUser(db, moderator, (d) => d.query(`select public.community_mute_member($1, $2, 60, 'spamming')`, [general.id, other]));
  const err = await asUser(db, other, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.gc, 'still here?'], ['42501']));
  assert.match(err.message, /muted/i);
  await asUser(db, tutor, (d) => d.query(`select public.community_mute_member($1, $2, 20000)`, [general.id, student]));
  await asAdmin(db, (d) => d.query(`update public.community_members set muted_until = now() - interval '1 minute' where user_id = $1`, [student]));
  await send(student, 'mute expired');
  await asUser(db, moderator, (d) => d.query(`select public.community_unmute_member($1, $2)`, [general.id, other]));
  await send(other, 'unmuted');
  const audit = await asAdmin(db, (d) => d.query(`select action from public.community_mod_actions where action in ('mute_member','unmute_member') order by created_at`));
  assert.deepEqual(audit.rows.map((r) => r.action), ['mute_member', 'mute_member', 'unmute_member']);
});

test('bans block reading and posting, honour moderator limits, and cannot target staff', async () => {
  const { db, student, other, moderator, tutor, general, send } = await setup();
  await asUser(db, moderator, (d) => expectError(d, `select public.community_ban_member($1, $2, '', null)`, [general.id, other], ['22023']));
  await asUser(db, moderator, (d) => expectError(d, `select public.community_ban_member($1, $2, '', 31)`, [general.id, other], ['22023']));
  await asUser(db, moderator, (d) => expectError(d, `select public.community_ban_member($1, $2, '', 7)`, [general.id, tutor], ['42501']));
  await asUser(db, moderator, (d) => d.query(`select public.community_ban_member($1, $2, 'abuse', 7)`, [general.id, student]));
  const role = await asUser(db, student, (d) => d.query(`select public.community_role($1) as r`, [general.id]));
  assert.equal(role.rows[0].r, 'banned');
  const hidden = await asUser(db, student, (d) => d.query(`select * from public.community_messages_list($1)`, [general.gc]));
  assert.equal(hidden.rows.length, 0);
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, 'let me in')`, [general.gc], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select public.community_join($1)`, [general.id], ['42501']));
  const summary = await asUser(db, student, (d) => d.query(`select * from public.community_unread_summary()`));
  assert.equal(summary.rows.filter((r) => r.community_id === general.id).length, 0);
  // staff can ban for longer
  await asUser(db, tutor, (d) => d.query(`select public.community_ban_member($1, $2, 'repeat abuse', 90)`, [general.id, other]));
  await asAdmin(db, (d) => d.query(`update public.community_bans set expires_at = now() - interval '1 day' where user_id = $1`, [student]));
  const back = await asUser(db, student, (d) => d.query(`select public.community_role($1) as r`, [general.id]));
  assert.equal(back.rows[0].r, 'member');
  await send(student, 'I am back');
  await asUser(db, moderator, (d) => d.query(`select public.community_unban_member($1, $2)`, [general.id, other]));
  const unbanned = await asUser(db, other, (d) => d.query(`select public.community_role($1) as r`, [general.id]));
  assert.equal(unbanned.rows[0].r, 'member');
});

test('banned members are skipped for notifications and the ban reason is visible to the banned user', async () => {
  const { db, student, other, moderator, general, send } = await setup();
  const parent = await send(other, 'question');
  await asUser(db, student, (d) => d.query(`select public.community_set_follow($1, true)`, [parent.message.id]));
  await asUser(db, moderator, (d) => d.query(`select public.community_ban_member($1, $2, 'cheating', 3)`, [general.id, student]));
  const r = await asUser(db, other, (d) => d.query(`select public.community_send_message($1, $2, '[]'::jsonb, $3) as r`, [general.gc, 'answer', parent.message.id]));
  assert.deepEqual(r.rows[0].r.notify_user_ids, [], 'banned follower is not notified');
  const ban = await asUser(db, student, (d) => d.query(`select reason from public.community_bans where community_id = $1`, [general.id]));
  assert.equal(ban.rows[0].reason, 'cheating');
  const notVisible = await asUser(db, other, (d) => d.query(`select * from public.community_bans`));
  assert.equal(notVisible.rows.length, 0);
});

test('leaving removes membership and read state; moderators must be demoted before leaving', async () => {
  const { db, student, moderator, general } = await setup();
  await asUser(db, student, (d) => d.query(`select public.community_leave($1)`, [general.id]));
  const role = await asUser(db, student, (d) => d.query(`select public.community_role($1) as r`, [general.id]));
  assert.equal(role.rows[0].r, 'none');
  const reads = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_channel_reads where user_id = $1`, [student]));
  assert.equal(reads.rows[0].n, 0);
  await asUser(db, moderator, (d) => d.query(`select public.community_leave($1)`, [general.id]));
  const still = await asUser(db, moderator, (d) => d.query(`select public.community_role($1) as r`, [general.id]));
  assert.equal(still.rows[0].r, 'moderator');
});

test('members can update only their own notification preferences', async () => {
  const { db, student, other, general } = await setup();
  await asUser(db, student, (d) => d.query(`update public.community_members set notify_level = 'all', notify_live = false where community_id = $1`, [general.id]));
  const mine = await asUser(db, student, (d) => d.query(`select notify_level, notify_live from public.community_members where community_id = $1`, [general.id]));
  assert.equal(mine.rows[0].notify_level, 'all');
  assert.equal(mine.rows[0].notify_live, false);
  const touched = await asUser(db, student, (d) => d.query(`update public.community_members set notify_level = 'none' where community_id = $1 and user_id = $2`, [general.id, other]));
  assert.equal(touched.affectedRows ?? touched.rowCount, 0, "someone else's preferences are untouchable");
});
