// Message read receipts: who viewed a message, when, and (for announcements)
// which members have not viewed yet. Recording is authenticated and idempotent;
// visibility is staff/moderator-only; nothing can be fabricated client-side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asAnon, asAdmin, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Ada Student' });
  const other = await createUser(db, { name: 'Bayo Other' });
  const tutor = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  const admin = await createUser(db, { name: 'Admin Ayo', role: 'admin' });
  const ids = await asAdmin(db, (d) => d.query(`select c.id,
      (select id from public.community_channels ch where ch.community_id = c.id and ch.slug = 'general') as general_channel,
      (select id from public.community_channels ch where ch.community_id = c.id and ch.slug = 'announcements') as announcements_channel
    from public.communities c where c.slug = 'general'`));
  const general = ids.rows[0];
  const send = (user, content, extra = {}) => asUser(db, user, (d) => d.query(
    `select public.community_send_message($1, $2, '[]'::jsonb) as r`,
    [extra.channelId || general.general_channel, content]
  )).then((r) => r.rows[0].r);
  return { db, student, other, tutor, admin, general, send };
}

test('views are recorded once per user, keep the first timestamp, and never count the author', async () => {
  const { db, student, other, send, general } = await setup();
  const message = (await send(student, 'please read this')).message;

  const first = await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[]) as n`, [[message.id]]));
  assert.equal(first.rows[0].n, 1);
  // Repeat calls are write-free: the second insert hits the primary key.
  const again = await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[]) as n`, [[message.id, message.id]]));
  assert.equal(again.rows[0].n, 0, 'the same user is never counted twice');

  const rows = await asAdmin(db, (d) => d.query(`select user_id, viewed_at from public.community_message_views where message_id = $1`, [message.id]));
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0].user_id, other);
  assert.ok(rows.rows[0].viewed_at);

  // The author's own "view" is not a receipt.
  const own = await asUser(db, student, (d) => d.query(`select public.community_message_record_views($1::bigint[]) as n`, [[message.id]]));
  assert.equal(own.rows[0].n, 0);
  const final = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_message_views where message_id = $1`, [message.id]));
  assert.equal(final.rows[0].n, 1);

  // Views of messages in communities the caller cannot read are not recorded.
  const outsider = await createUser(db, { name: 'Outsider Olive' });
  await asAdmin(db, (d) => d.query(`delete from public.community_members where user_id = $1`, [outsider]));
  const foreign = await asUser(db, outsider, (d) => d.query(`select public.community_message_record_views($1::bigint[]) as n`, [[message.id]]));
  assert.equal(foreign.rows[0].n, 0, 'non-members record nothing');
  void general;
});

test('viewers lists are staff-only; students never see who viewed what', async () => {
  const { db, student, other, tutor, send } = await setup();
  const message = (await send(student, 'who saw this?')).message;
  await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[])`, [[message.id]]));

  await asUser(db, other, (d) => expectError(d, `select public.community_message_viewers($1)`, [message.id], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select public.community_message_viewers($1)`, [message.id], ['42501']));

  const viewers = await asUser(db, tutor, (d) => d.query(`select public.community_message_viewers($1) as v`, [message.id]));
  const payload = viewers.rows[0].v;
  assert.equal(payload.message_id, message.id);
  assert.equal(payload.viewer_count, 1);
  assert.equal(payload.viewers.length, 1);
  assert.equal(payload.viewers[0].name, 'Bayo Other');
  assert.ok(payload.viewers[0].viewed_at, 'the exact first-view time is returned');
  assert.equal(payload.is_announcement, false);
  assert.equal(payload.audience_count, null, 'non-announcements have no reliable audience');

  // The per-message count on the message view is only computed for moderators.
  const asStudent = await asUser(db, other, (d) => d.query(`select viewer_count from public.community_message_view where id = $1`, [message.id]));
  assert.equal(asStudent.rows[0].viewer_count, null, 'students never receive view data');
  const asTutor = await asUser(db, tutor, (d) => d.query(`select viewer_count from public.community_message_view where id = $1`, [message.id]));
  assert.equal(asTutor.rows[0].viewer_count, 1);
});

test('announcements list exactly the members who have not viewed yet', async () => {
  const { db, student, other, tutor, general, send } = await setup();
  const announcement = (await send(tutor, 'Compulsory mock exam on Friday', { channelId: general.announcements_channel })).message;
  assert.equal(announcement.is_announcement, true);

  await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[])`, [[announcement.id]]));

  const before = await asUser(db, tutor, (d) => d.query(`select public.community_message_viewers($1) as v`, [announcement.id]));
  const payload = before.rows[0].v;
  assert.equal(payload.is_announcement, true);
  assert.ok(payload.audience_count >= 2, 'audience = active members minus the author');
  assert.equal(payload.viewer_count, 1);
  const nonViewers = payload.non_viewers.map((m) => m.user_id);
  assert.ok(nonViewers.includes(student), 'a member who has not viewed is listed by name');
  assert.ok(!nonViewers.includes(other), 'the viewer is not listed as a non-viewer');
  assert.ok(!nonViewers.includes(tutor), 'the author is never part of the audience');

  // Once the straggler views the announcement, the list empties.
  await asUser(db, student, (d) => d.query(`select public.community_message_record_views($1::bigint[])`, [[announcement.id]]));
  const after = await asUser(db, tutor, (d) => d.query(`select public.community_message_viewers($1) as v`, [announcement.id]));
  assert.equal(after.rows[0].v.viewer_count, 2);
  const remaining = after.rows[0].v.non_viewers.filter((m) => [student, other].includes(m.user_id));
  assert.deepEqual(remaining, [], 'both members have now viewed');
});

test('read receipts cannot be fabricated: no direct writes, no anon access, no cross-reads', async () => {
  const { db, student, other, tutor, send } = await setup();
  const message = (await send(student, 'authentic only')).message;

  // Authenticated clients cannot insert view rows (no insert grant/policy).
  await asUser(db, other, (d) => expectError(d,
    `insert into public.community_message_views (community_id, message_id, user_id) values ($1, $2, $3)`,
    [message.community_id, message.id, student], ['42501']));
  // Anon has no access at all (table and function).
  await asAnon(db, (d) => expectError(d, `select * from public.community_message_views limit 1`, [], ['42501']));
  await asAnon(db, (d) => expectError(d, `select public.community_message_record_views($1::bigint[])`, [[message.id]], ['42501']));

  // A member cannot read view rows of a community they cannot moderate
  // (RLS returns nothing, silently).
  await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[])`, [[message.id]]));
  const asMember = await asUser(db, other, (d) => d.query(`select count(*)::int as n from public.community_message_views where message_id = $1`, [message.id]));
  assert.equal(asMember.rows[0].n, 0, 'members see no view rows even for messages they viewed');

  // Community moderators (promoted members) DO get read access.
  await asUser(db, tutor, (d) => d.query(`select public.community_member_set_role($1, $2, 'moderator')`, [message.community_id, other]));
  const asModerator = await asUser(db, other, (d) => d.query(`select count(*)::int as n from public.community_message_views where message_id = $1`, [message.id]));
  assert.equal(asModerator.rows[0].n, 1);
});

test('deleted messages clean up their receipts and unknown ids are ignored', async () => {
  const { db, student, other, tutor, send } = await setup();
  const message = (await send(student, 'gone soon')).message;
  await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[])`, [[message.id]]));
  const junk = await asUser(db, other, (d) => d.query(`select public.community_message_record_views($1::bigint[]) as n`, [[999999999, message.id]]));
  assert.equal(junk.rows[0].n, 0, 'unknown ids record nothing');

  await asUser(db, tutor, (d) => d.query(`select public.community_delete_message($1)`, [message.id]));
  const views = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_message_views where message_id = $1`, [message.id]));
  assert.equal(views.rows[0].n, 0, 'receipts cascade away with the message');
  await asUser(db, tutor, (d) => expectError(d, `select public.community_message_viewers($1)`, [message.id], ['P0002']));
});
