// Messaging behaviour: send, edit, delete, threads, reactions, pins, mentions,
// follow, unread counts, pagination, search, rate limits, attachments.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asAdmin, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Ada Student' });
  const other = await createUser(db, { name: 'Bayo Other' });
  const third = await createUser(db, { name: 'Chika Third' });
  const tutor = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  const c = await asAdmin(db, (d) =>
    d.query(`select c.id, c.announcements, c.general, c.live from (select x.id,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'announcements') as announcements,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'general') as general,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'live') as live
      from public.communities x where x.slug = 'general') c`)
  );
  const general = c.rows[0];
  const send = (user, content, extra = {}) =>
    asUser(db, user, (d) =>
      d.query(`select public.community_send_message($1, $2, $3::jsonb, $4, $5::uuid[], $6) as r`, [
        extra.channelId || general.general, content, JSON.stringify(extra.attachments || []),
        extra.replyToId || null, (extra.mentions || []).map((u) => u), extra.liveSessionId || null,
      ])
    ).then((r) => r.rows[0].r);
  return { db, student, other, third, tutor, general, send };
}

test('sending: trims content, snapshots author, updates channel pointer, rejects empty/oversized', async () => {
  const { db, student, other, general, send } = await setup();
  const r = await send(student, '  Hello <b>world</b>  ');
  assert.equal(r.message.content, 'Hello <b>world</b>', 'content is stored verbatim (trimmed) and rendered as text client-side');
  assert.equal(r.message.author_name, 'Ada Student');
  assert.equal(r.message.author_role, 'member');
  assert.equal(r.message.channel_id, general.general);
  assert.deepEqual(r.notify_user_ids, []);

  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.general, '   '], ['22023']));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.general, 'x'.repeat(4001)], ['22023']));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, $3::jsonb)`, [general.general, '', JSON.stringify([{ kind: 'file', url: 'https://x' }, {}, {}])], ['22023', '23514']));

  const channel = await asAdmin(db, (d) => d.query(`select last_message_id, last_message_at from public.community_channels where id = $1`, [general.general]));
  assert.equal(channel.rows[0].last_message_id, r.message.id);
  assert.ok(channel.rows[0].last_message_at);

  const otherView = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1)`, [general.general]));
  assert.equal(otherView.rows[0].id, r.message.id);
  assert.deepEqual(otherView.rows[0].reactions, {});
  assert.deepEqual(otherView.rows[0].my_reactions, []);
});

test('attachments keep their metadata and are limited to five per message', async () => {
  const { db, student, general, send } = await setup();
  const attachments = [
    { kind: 'image', url: 'https://files.example/community/x/1.jpg', name: 'photo.jpg', mime: 'image/jpeg', size: 1200, width: 100, height: 50 },
    { kind: 'file', url: 'https://files.example/community/x/2.pdf', name: 'notes.pdf', mime: 'application/pdf', size: 5000 },
    { kind: 'audio', url: 'https://files.example/community/x/3.webm', name: 'voice.webm', mime: 'audio/webm', size: 900, duration: 4.2 },
  ];
  const r = await send(student, 'see attached', { attachments });
  assert.equal(r.message.attachments.length, 3);
  assert.equal(r.message.attachments[0].name, 'photo.jpg');
  const six = Array.from({ length: 6 }, () => ({ kind: 'file', url: 'https://files.example/a.pdf', name: 'a.pdf' }));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, $3::jsonb)`, [general.general, 'x', JSON.stringify(six)], ['22023']));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, $3::jsonb)`, [general.general, 'x', JSON.stringify([{ kind: 'exe', url: 'https://x/e.exe' }])], ['23514']));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, $3::jsonb)`, [general.general, 'x', JSON.stringify([{ kind: 'file', url: 'http://insecure/a.pdf' }])], ['23514']));
});

test('editing: only the author, sets edited_at, cannot clear the message or exceed length', async () => {
  const { db, student, other, general, send } = await setup();
  const m = await send(student, 'original');
  await asUser(db, other, (d) => expectError(d, `select public.community_edit_message($1, $2, $3::jsonb)`, [m.message.id, 'hacked', '[]'], ['42501']));
  const edited = await asUser(db, student, (d) => d.query(`select public.community_edit_message($1, $2, $3::jsonb) as r`, [m.message.id, 'edited', '[]']));
  assert.ok(edited.rows[0].r.message.edited_at);
  assert.equal(edited.rows[0].r.message.content, 'edited');
  await asUser(db, student, (d) => expectError(d, `select public.community_edit_message($1, $2, $3::jsonb)`, [m.message.id, '', '[]'], ['22023']));
  // Direct table edits cannot change identity or smuggle a pin.
  await asUser(db, student, (d) => expectError(d, `update public.community_messages set is_pinned = true where id = $1`, [m.message.id], ['42501']));
  await asUser(db, student, (d) => expectError(d, `update public.community_messages set channel_id = $2 where id = $1`, [m.message.id, general.live], ['42501']));
});

test('deleting: author soft-deletes and clears content; moderators remove and are audited', async () => {
  const { db, student, other, tutor, general, send } = await setup();
  const mine = await send(student, 'mine');
  const theirs = await send(other, 'theirs');

  await asUser(db, student, (d) => expectError(d, `select public.community_delete_message($1)`, [theirs.message.id], ['42501']));
  await asUser(db, student, (d) => d.query(`select public.community_delete_message($1)`, [mine.message.id]));
  const stored = await asAdmin(db, (d) => d.query(`select content, attachments, deleted_at is not null as deleted, delete_reason from public.community_messages where id = $1`, [mine.message.id]));
  assert.equal(stored.rows[0].content, '');
  assert.equal(stored.rows[0].deleted, true);
  assert.equal(stored.rows[0].delete_reason, '');
  const list = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1)`, [general.general]));
  assert.equal(list.rows.filter((r) => r.id === mine.message.id).length, 0, 'deleted messages disappear from lists');
  await asUser(db, student, (d) => expectError(d, `select public.community_edit_message($1, $2, $3::jsonb)`, [mine.message.id, 'back', '[]'], ['P0002']));

  await asUser(db, tutor, (d) => d.query(`select public.community_delete_message($1, $2)`, [theirs.message.id, 'spam']));
  const audit = await asAdmin(db, (d) => d.query(`select action, target_user_id, target_message_id, reason from public.community_mod_actions`));
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0].action, 'remove_message');
  assert.equal(audit.rows[0].reason, 'spam');
  assert.equal(audit.rows[0].target_user_id, other);
  const gone = await asAdmin(db, (d) => d.query(`select delete_reason from public.community_messages where id = $1`, [theirs.message.id]));
  assert.equal(gone.rows[0].delete_reason, 'spam');

  // Hard delete is staff-only.
  await asUser(db, other, (d) => expectError(d, `select public.community_purge_message($1)`, [theirs.message.id], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_purge_message($1, $2)`, [theirs.message.id, 'illegal']));
  const purged = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_messages where id = $1`, [theirs.message.id]));
  assert.equal(purged.rows[0].n, 0);
});

test('threads: replies increment and decrement reply_count and expose a preview', async () => {
  const { db, student, other, general, send } = await setup();
  const parent = await send(student, 'How do I balance equations?');
  const r1 = await send(other, 'Start with the metals', { replyToId: parent.message.id });
  assert.equal(r1.message.reply_preview.author_name, 'Ada Student');
  assert.match(r1.message.reply_preview.content, /balance/);
  assert.deepEqual(r1.notify_user_ids, [student], 'the parent author is notified');

  await asUser(db, other, (d) => d.query(`select public.community_delete_message($1)`, [r1.message.id]));
  const count = await asUser(db, student, (d) => d.query(`select id, reply_count from public.community_messages_list($1)`, [general.general]));
  assert.equal(count.rows.find((r) => r.id === parent.message.id).reply_count, 0);

  const r2 = await send(other, 'List the ions first', { replyToId: parent.message.id });
  const r3 = await send(student, 'thanks!', { replyToId: r2.message.id });
  assert.deepEqual(r3.notify_user_ids, [other]);
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, '[]'::jsonb, $3)`, [general.general, 'reply to nothing', 999999], ['P0002']));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, '[]'::jsonb, $3)`, [general.live, 'cross channel', parent.message.id], ['P0002']));

  const thread = await asUser(db, other, (d) => d.query(`select * from public.community_messages_thread($1)`, [parent.message.id]));
  assert.equal(thread.rows.length, 3, 'parent + two live replies');
});

test('following a thread notifies the follower on new replies (not on their own)', async () => {
  const { db, student, other, third, general, send } = await setup();
  const parent = await send(student, 'question');
  await asUser(db, third, (d) => d.query(`select public.community_set_follow($1, true)`, [parent.message.id]));
  const follow = await asUser(db, third, (d) => d.query(`select followed_by_me from public.community_messages_list($1)`, [general.general]));
  assert.equal(follow.rows[0].followed_by_me, true);
  const reply = await send(other, 'answer', { replyToId: parent.message.id });
  assert.deepEqual([...reply.notify_user_ids].sort(), [student, third].sort());
  const own = await send(third, 'also wondering', { replyToId: parent.message.id });
  assert.deepEqual(own.notify_user_ids, [student], 'followers are not notified about their own reply');
  await asUser(db, third, (d) => d.query(`select public.community_set_follow($1, false)`, [parent.message.id]));
  const later = await send(other, 'another', { replyToId: parent.message.id });
  assert.deepEqual(later.notify_user_ids, [student]);
});

test('reactions toggle and aggregate per emoji; deleted messages cannot be reacted to', async () => {
  const { db, student, other, general, send } = await setup();
  const m = await send(student, 'nice one');
  await asUser(db, student, (d) => d.query(`select public.community_set_reaction($1, $2, true)`, [m.message.id, '👍']));
  await asUser(db, other, (d) => d.query(`select public.community_set_reaction($1, $2, true)`, [m.message.id, '👍']));
  await asUser(db, other, (d) => d.query(`select public.community_set_reaction($1, $2, true)`, [m.message.id, '🎉']));
  let view = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1)`, [general.general]));
  assert.deepEqual(view.rows[0].reactions, { '👍': 2, '🎉': 1 });
  assert.deepEqual([...view.rows[0].my_reactions].sort(), ['🎉', '👍']);
  view = await asUser(db, student, (d) => d.query(`select * from public.community_messages_list($1)`, [general.general]));
  assert.deepEqual(view.rows[0].my_reactions, ['👍']);
  await asUser(db, other, (d) => d.query(`select public.community_set_reaction($1, $2, false)`, [m.message.id, '🎉']));
  view = await asUser(db, student, (d) => d.query(`select * from public.community_messages_list($1)`, [general.general]));
  assert.deepEqual(view.rows[0].reactions, { '👍': 2 });
  await asUser(db, student, (d) => expectError(d, `select public.community_set_reaction($1, $2, true)`, [m.message.id, ''], ['22023']));

  await asUser(db, student, (d) => d.query(`select public.community_delete_message($1)`, [m.message.id]));
  await asUser(db, other, (d) => expectError(d, `select public.community_set_reaction($1, $2, true)`, [m.message.id, '👍'], ['P0002']));
});

test('pins are moderator-only, capped at ten, and listed newest-first', async () => {
  const { db, student, tutor, general, send } = await setup();
  const a = await send(tutor, 'pin me');
  await asUser(db, student, (d) => expectError(d, `select public.community_set_pin($1, true)`, [a.message.id], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_set_pin($1, true)`, [a.message.id]));
  for (let i = 0; i < 9; i += 1) {
    const m = await send(tutor, `pinned ${i}`);
    await asUser(db, tutor, (d) => d.query(`select public.community_set_pin($1, true)`, [m.message.id]));
  }
  const overflow = await send(tutor, 'one too many');
  await asUser(db, tutor, (d) => expectError(d, `select public.community_set_pin($1, true)`, [overflow.message.id], ['22023']));
  const pinned = await asUser(db, student, (d) => d.query(`select id from public.community_pinned_messages($1)`, [general.general]));
  assert.equal(pinned.rows.length, 10);
  assert.equal(pinned.rows[0].id !== a.message.id, true);
  await asUser(db, tutor, (d) => d.query(`select public.community_set_pin($1, false)`, [a.message.id]));
  const after = await asUser(db, student, (d) => d.query(`select count(*)::int as n from public.community_pinned_messages($1)`, [general.general]));
  assert.equal(after.rows[0].n, 9);
});

test('mentions resolve only to active members, never the sender, at most ten', async () => {
  const { db, student, other, third, tutor, general, send } = await setup();
  const outsider = await createUser(db, { name: 'Outsider' });
  await asAdmin(db, (d) => d.query(`delete from public.community_members where user_id = $1`, [outsider]));
  const r = await send(student, 'hi @Bayo @Chika @Outsider @me', { mentions: [other, third, outsider, student, tutor] });
  assert.deepEqual([...r.notify_user_ids].sort(), [other, third].sort());
  const stored = await asAdmin(db, (d) => d.query(`select user_id from public.community_mentions where message_id = $1 order by user_id`, [r.message.id]));
  assert.equal(stored.rows.length, 2);
  const summary = await asUser(db, other, (d) => d.query(`select mention_count from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].mention_count, 1);
});

test('unread counts exclude your own messages, cap at 100 and reset on mark_read', async () => {
  const { db, student, other, tutor, general, send } = await setup();
  await send(student, 'a');
  let summary = await asUser(db, other, (d) => d.query(`select * from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].unread_count, 1);
  summary = await asUser(db, student, (d) => d.query(`select * from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].unread_count, 0, 'own messages are not unread');

  for (let i = 0; i < 150; i += 1) await send(tutor, `msg ${i}`);
  summary = await asUser(db, other, (d) => d.query(`select * from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].unread_count, 100, 'count is capped to keep the query cheap');

  await asUser(db, other, (d) => d.query(`select public.community_channel_mark_read($1, $2)`, [general.general, 5]));
  summary = await asUser(db, other, (d) => d.query(`select * from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].unread_count, 100);
  // cannot mark future messages as read
  await asUser(db, other, (d) => d.query(`select public.community_channel_mark_read($1, $2)`, [general.general, 10_000_000]));
  const next = await send(student, 'after read');
  summary = await asUser(db, other, (d) => d.query(`select * from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].unread_count, 1);
  assert.equal(summary.rows[0].last_message_id, next.message.id);
  await asUser(db, other, (d) => d.query(`select public.community_channel_mark_read($1, $2)`, [general.general, next.message.id]));
  summary = await asUser(db, other, (d) => d.query(`select * from public.community_unread_summary() where channel_id = $1`, [general.general]));
  assert.equal(summary.rows[0].unread_count, 0);
});

test('pagination is keyset-based: newest page, older pages, and incremental fetch', async () => {
  const { db, student, other, tutor, general, send } = await setup();
  for (let i = 0; i < 120; i += 1) await send(tutor, `m${i}`);
  const latest = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1, null, null, 50)`, [general.general]));
  assert.equal(latest.rows.length, 50);
  assert.equal(latest.rows[0].content, 'm119');
  assert.equal(latest.rows[49].content, 'm70');
  const older = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1, $2, null, 50)`, [general.general, latest.rows[49].id]));
  assert.equal(older.rows[0].content, 'm69');
  assert.equal(older.rows[49].content, 'm20');
  const incremental = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1, null, $2, 100)`, [general.general, latest.rows[0].id]));
  assert.equal(incremental.rows.length, 0);
  await send(tutor, 'm120');
  const after = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1, null, $2, 100)`, [general.general, latest.rows[0].id]));
  assert.equal(after.rows.length, 1);
  assert.equal(after.rows[0].content, 'm120');
  const capped = await asUser(db, other, (d) => d.query(`select * from public.community_messages_list($1, null, null, 5000)`, [general.general]));
  assert.equal(capped.rows.length, 100, 'page size is capped at 100');
});

test('search uses full-text matching, honours membership and caps paging', async () => {
  const { db, student, other, general, send } = await setup();
  await send(student, 'Photosynthesis converts light energy into chemical energy');
  await send(student, 'The mitochondria is the powerhouse of the cell');
  await send(student, 'Quadratic equations can be solved by factorising');
  const hits = await asUser(db, other, (d) => d.query(`select content from public.community_search($1, $2)`, [general.id, 'photosynthesis']));
  assert.equal(hits.rows.length, 1);
  const stemmed = await asUser(db, other, (d) => d.query(`select content from public.community_search($1, $2)`, [general.id, 'solve equation']));
  assert.match(stemmed.rows[0].content, /Quadratic/);
  const none = await asUser(db, other, (d) => d.query(`select * from public.community_search($1, $2)`, [general.id, 'zzzz nothing']));
  assert.equal(none.rows.length, 0);
  const outsider = await createUser(db, { name: 'Outsider' });
  await asAdmin(db, (d) => d.query(`delete from public.community_members where user_id = $1`, [outsider]));
  const hidden = await asUser(db, outsider, (d) => d.query(`select * from public.community_search($1, $2)`, [general.id, 'photosynthesis']));
  assert.equal(hidden.rows.length, 0);
});

test('announcements are tutor/admin only and need a meaningful body', async () => {
  const { db, student, tutor, general, send } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.announcements, 'JAMB mock on Friday'], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.announcements, 'short'], ['22023']));
  const r = await send(tutor, 'JAMB mock exam holds Friday at 4pm.', { channelId: general.announcements });
  assert.equal(r.message.is_announcement, true);
  assert.equal(r.message.author_role, 'tutor');
  const member = await asUser(db, student, (d) => d.query(`select count(*)::int as n from public.community_messages_list($1)`, [general.announcements]));
  assert.equal(member.rows[0].n, 1);
});

test('slow mode and the per-minute rate limit apply to members, not tutors', async () => {
  const { db, student, tutor, general, send } = await setup();
  await asAdmin(db, (d) => d.query(`update public.community_channels set slow_mode_seconds = 30 where id = $1`, [general.general]));
  await send(student, 'first');
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.general, 'too fast'], ['SB001']));
  await send(tutor, 'tutors are exempt');
  await asAdmin(db, (d) => d.query(`update public.community_channels set slow_mode_seconds = 0 where id = $1`, [general.general]));
  for (let i = 0; i < 9; i += 1) await send(student, `burst ${i}`);
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.general, 'over the limit'], ['SB002']));
  await send(tutor, 'tutor still fine');
});

test('locked and archived channels are read-only for everyone but staff', async () => {
  const { db, student, tutor, general, send } = await setup();
  await asAdmin(db, (d) => d.query(`update public.community_channels set is_locked = true where id = $1`, [general.general]));
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.general, 'locked'], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.general, 'staff too'], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select public.community_set_channel_lock($1, false)`, [general.general], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_set_channel_lock($1, false)`, [general.general]));
  await send(student, 'open again');
  await asUser(db, tutor, (d) => d.query(`select public.community_set_channel_lock($1, true)`, [general.general]));
});

test('live-channel chat is only accepted while a live session is running', async () => {
  const { db, student, tutor, general, send } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [general.live, 'no session'], ['42501']));
  const session = await asUser(db, tutor, (d) =>
    d.query(`insert into public.community_live_sessions (community_id, title, host_id, host_name, chat_channel_id, room_name, starts_at)
             values ($1, 'Physics live lesson', $2, 'Tutor Tunde', $3, 'test-room-1', now()) returning id`, [general.id, tutor, general.live])
  );
  const sid = session.rows[0].id;
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2, '[]'::jsonb, null, '{}'::uuid[], $3)`, [general.live, 'scheduled', sid], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_live_set_status($1, 'live')`, [sid]));
  const chat = await send(student, 'hello from the room', { channelId: general.live, liveSessionId: sid });
  assert.equal(chat.message.live_session_id, sid);
  await asUser(db, student, (d) => d.query(`select public.community_live_heartbeat($1)`, [sid]));
});

test('reports are private to the reporter and moderators; duplicates update in place', async () => {
  const { db, student, other, third, tutor, general, send } = await setup();
  const bad = await send(other, 'spammy message');
  const id = await asUser(db, student, (d) => d.query(`select public.community_report_message($1, $2, $3) as id`, [bad.message.id, 'spam', 'repeated advertising'])).then((r) => r.rows[0].id);
  const again = await asUser(db, student, (d) => d.query(`select public.community_report_message($1, $2, $3) as id`, [bad.message.id, 'abuse', ''])).then((r) => r.rows[0].id);
  assert.equal(id, again);
  const mine = await asUser(db, student, (d) => d.query(`select reason from public.community_reports`));
  assert.equal(mine.rows[0].reason, 'abuse');
  const notMine = await asUser(db, third, (d) => d.query(`select * from public.community_reports`));
  assert.equal(notMine.rows.length, 0);
  await asUser(db, third, (d) => expectError(d, `select public.community_report_message($1, $2)`, [bad.message.id, 'bogus'], ['22023']));
  const mods = await asUser(db, tutor, (d) => d.query(`select * from public.community_reports`));
  assert.equal(mods.rows.length, 1);
  // A non-moderator cannot even confirm the report exists.
  await asUser(db, third, (d) => expectError(d, `select public.community_decide_report($1, true)`, [id], ['P0002']));
  await asUser(db, tutor, (d) => d.query(`select public.community_decide_report($1, true, 'removed')`, [id]));
  const resolved = await asUser(db, student, (d) => d.query(`select status from public.community_reports where id = $1`, [id]));
  assert.equal(resolved.rows[0].status, 'resolved');
});

// ---------------------------------------------------------------------------
// The production send path goes through PostgREST, which binds named RPC
// arguments "as-is": a JS array arrives as a jsonb array, a JSON.stringify'd
// value arrives as a string scalar. The 2027-01-01 outage ("A message can have
// at most 5 attachments" for every plain text message) was exactly that
// double-encoding, hidden by a check that lumped "not an array" together with
// "too many". These tests pin both sides.
// ---------------------------------------------------------------------------
test('sends and edits bind attachments the way PostgREST does: arrays work, string scalars fail with a clear type error', async () => {
  const { db, student, general, send } = await setup();
  // Zero attachments as a real jsonb array: a plain "Hi" must succeed.
  const plain = await asUser(db, student, (d) =>
    d.query(`select public.community_send_message($1, 'Hi', '[]'::jsonb) as r`, [general.general]));
  assert.equal(plain.rows[0].r.message.content, 'Hi');

  // The old bug: the client pre-stringified the array, so PostgREST delivered
  // the JSON string "[]" to the jsonb parameter. This must fail - but as a
  // type error, never as the misleading 5-attachment error.
  const err = await asUser(db, student, (d) =>
    expectError(d, `select public.community_send_message($1, 'Hi', $2::jsonb)`, [general.general, JSON.stringify('[]')], ['22023']));
  assert.match(err.message, /Attachments must be a list/);

  // Five valid attachments pass; six fail with the real count error.
  const five = Array.from({ length: 5 }, (_, i) => ({ kind: 'file', url: `https://files.example/community/x/${i}.pdf`, mime: 'application/pdf', size: 10 }));
  const ok = await asUser(db, student, (d) =>
    d.query(`select public.community_send_message($1, 'five files', $2::jsonb) as r`, [general.general, JSON.stringify(five)]));
  assert.equal(ok.rows[0].r.message.attachments.length, 5);
  const six = [...five, { kind: 'file', url: 'https://files.example/community/x/5.pdf', mime: 'application/pdf', size: 10 }];
  const countErr = await asUser(db, student, (d) =>
    expectError(d, `select public.community_send_message($1, 'six files', $2::jsonb)`, [general.general, JSON.stringify(six)], ['22023']));
  assert.match(countErr.message, /at most 5 attachments/);

  // The same double-encoding used to break every edit; the type error must
  // now be explicit there too.
  const editErr = await asUser(db, student, (d) =>
    expectError(d, `select public.community_edit_message($1, 'edited', $2::jsonb)`, [plain.rows[0].r.message.id, JSON.stringify('[]')], ['22023']));
  assert.match(editErr.message, /Attachments must be a list/);
  const edited = await asUser(db, student, (d) =>
    d.query(`select public.community_edit_message($1, 'edited', '[]'::jsonb) as r`, [plain.rows[0].r.message.id]));
  assert.equal(edited.rows[0].r.message.content, 'edited');
  void send;
});
