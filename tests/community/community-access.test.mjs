// Access control: who can see and do what. Every assertion runs the real RLS
// policies and SQL functions against PostgreSQL (PGlite).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asAnon, asService, asAdmin, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Ada Student' });
  const other = await createUser(db, { name: 'Bayo Other' });
  const tutor = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  const admin = await createUser(db, { name: 'Admin Ayo', role: 'admin' });
  const ids = await asAdmin(db, (d) =>
    d.query(`select c.id, c.slug, (select id from public.community_channels ch where ch.community_id = c.id and ch.slug = 'general') as general_channel,
                    (select id from public.community_channels ch where ch.community_id = c.id and ch.slug = 'announcements') as announcements_channel
             from public.communities c where c.slug in ('general','mathematics') order by c.slug`)
  );
  const [general, mathematics] = ids.rows;
  return { db, student, other, tutor, admin, general, mathematics };
}

const TABLES = [
  'communities', 'community_channels', 'community_members', 'community_bans', 'community_messages',
  'community_reactions', 'community_mentions', 'community_thread_follows', 'community_channel_reads',
  'community_reports', 'community_mod_actions', 'community_live_sessions', 'community_live_attendance',
  'community_live_hands', 'community_notification_jobs', 'community_message_views',
];

test('anon role has no access to any community table or function', async () => {
  const { db } = await setup();
  for (const table of TABLES) {
    await asAnon(db, (d) => expectError(d, `select * from public.${table} limit 1`, [], ['42501']));
  }
  await asAnon(db, (d) => expectError(d, `select public.community_role($1)`, ['00000000-0000-0000-0000-000000000000'], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_unread_summary()`, [], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_message_view`, [], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_messages_list($1)`, ['00000000-0000-0000-0000-000000000000'], ['42501']));
  await asAnon(db, (d) => expectError(d, `select public.community_join($1)`, ['00000000-0000-0000-0000-000000000000'], ['42501']));
});

test('seed creates the six subject/general communities plus Premium with channels and auto-join for General', async () => {
  const { db } = await setup();
  const communities = await asAdmin(db, (d) => d.query(`select slug, kind, auto_join_new_students from public.communities order by slug`));
  assert.deepEqual(communities.rows.map((r) => r.slug), ['biology', 'chemistry', 'english', 'general', 'mathematics', 'physics', 'premium-class']);
  assert.equal(communities.rows.find((r) => r.slug === 'general').auto_join_new_students, true);
  const channels = await asAdmin(db, (d) => d.query(`select community_id, count(*)::int as n from public.community_channels group by community_id`));
  assert.ok(channels.rows.every((r) => r.n === 5), 'every community has five channels');
});

test('new students are auto-joined to General with read state seeded; tutors are not', async () => {
  const { db, general } = await setup();
  const freshman = await createUser(db, { name: 'Fresh Student' });
  const member = await asAdmin(db, (d) => d.query(`select status from public.community_members where community_id = $1 and user_id = $2`, [general.id, freshman]));
  assert.equal(member.rows[0].status, 'active');
  const reads = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_channel_reads where user_id = $1`, [freshman]));
  assert.equal(reads.rows[0].n, 5);
  const tutor = await createUser(db, { name: 'New Tutor', role: 'tutor' });
  const tutorRows = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_members where user_id = $1`, [tutor]));
  assert.equal(tutorRows.rows[0].n, 0);
});

test('non-members can discover communities but cannot read messages or post', async () => {
  const { db, student, other, mathematics } = await setup();
  const directory = await asUser(db, student, (d) => d.query(`select slug from public.communities order by slug`));
  assert.equal(directory.rows.length, 7);
  const channels = await asUser(db, student, (d) => d.query(`select slug from public.community_channels where community_id = $1`, [mathematics.id]));
  assert.equal(channels.rows.length, 5);

  // other joins and posts first
  await asUser(db, other, (d) => d.query(`select public.community_join($1)`, [mathematics.id]));
  const sent = await asUser(db, other, (d) => d.query(`select public.community_send_message($1, $2) as r`, [mathematics.general_channel, 'hello champions']));
  const messageId = sent.rows[0].r.message.id;

  const role = await asUser(db, student, (d) => d.query(`select public.community_role($1) as r`, [mathematics.id]));
  assert.equal(role.rows[0].r, 'none');
  const visible = await asUser(db, student, (d) => d.query(`select * from public.community_messages where community_id = $1`, [mathematics.id]));
  assert.equal(visible.rows.length, 0);
  const viaRpc = await asUser(db, student, (d) => d.query(`select * from public.community_messages_list($1)`, [mathematics.general_channel]));
  assert.equal(viaRpc.rows.length, 0);
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [mathematics.general_channel, 'sneaky'], ['42501']));
  // RLS filters silently for reads: a non-member gets zero rows, never an error.
  const thread = await asUser(db, student, (d) => d.query(`select * from public.community_messages_thread($1)`, [messageId]));
  assert.equal(thread.rows.length, 0);
  const search = await asUser(db, student, (d) => d.query(`select * from public.community_search($1, $2)`, [mathematics.id, 'hello']));
  assert.equal(search.rows.length, 0);
  const people = await asUser(db, student, (d) => d.query(`select * from public.community_member_search($1, $2)`, [mathematics.id, 'a']));
  assert.equal(people.rows.length, 0);
  const summary = await asUser(db, student, (d) => d.query(`select * from public.community_unread_summary()`));
  assert.equal(summary.rows.filter((r) => r.community_id === mathematics.id).length, 0);
});

test('members can read messages with the author snapshot; outsiders cannot', async () => {
  const { db, student, other, general } = await setup();
  await asUser(db, student, (d) => d.query(`select public.community_join($1)`, [general.id]));
  await asUser(db, other, (d) => d.query(`select public.community_join($1)`, [general.id]));
  const sent = await asUser(db, other, (d) => d.query(`select public.community_send_message($1, $2) as r`, [general.general_channel, 'good morning all']));
  const page = await asUser(db, student, (d) => d.query(`select * from public.community_messages_list($1)`, [general.general_channel]));
  assert.equal(page.rows.length, 1);
  assert.equal(page.rows[0].author_name, 'Bayo Other');
  assert.equal(page.rows[0].author_role, 'member');
  assert.equal(page.rows[0].content, 'good morning all');
  assert.equal(sent.rows[0].r.message.author_id, other);
});

test('approval-based communities keep pending members out until approved', async () => {
  const { db, student, tutor, mathematics } = await setup();
  await asAdmin(db, (d) => d.query(`update public.communities set join_policy = 'approval' where id = $1`, [mathematics.id]));
  const status = await asUser(db, student, (d) => d.query(`select public.community_join($1) as s`, [mathematics.id]));
  assert.equal(status.rows[0].s, 'pending');
  const pendingRead = await asUser(db, student, (d) => d.query(`select * from public.community_messages_list($1)`, [mathematics.general_channel]));
  assert.equal(pendingRead.rows.length, 0);
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, $2)`, [mathematics.general_channel, 'let me in'], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select public.community_member_decide($1, $2, true)`, [mathematics.id, student], ['42501']));

  await asUser(db, tutor, (d) => d.query(`select public.community_member_decide($1, $2, true)`, [mathematics.id, student]));
  const after = await asUser(db, student, (d) => d.query(`select public.community_role($1) as r, (select count(*)::int from public.community_channel_reads r where r.user_id = $2 and r.community_id = $1) as reads`, [mathematics.id, student]));
  assert.equal(after.rows[0].r, 'member');
  assert.equal(after.rows[0].reads, 5);
});

test('a pending member cannot promote themselves by writing the table directly', async () => {
  const { db, student, mathematics } = await setup();
  await asAdmin(db, (d) => d.query(`update public.communities set join_policy = 'approval' where id = $1`, [mathematics.id]));
  await asUser(db, student, (d) => d.query(`select public.community_join($1)`, [mathematics.id]));
  await asUser(db, student, (d) => expectError(d, `update public.community_members set status = 'active' where community_id = $1 and user_id = $2`, [mathematics.id, student], ['42501']));
  await asUser(db, student, (d) => expectError(d, `update public.community_members set role = 'moderator' where community_id = $1 and user_id = $2`, [mathematics.id, student], ['42501']));
  // But they may still change their own notification preferences.
  await asUser(db, student, (d) => d.query(`update public.community_members set notify_level = 'none' where community_id = $1 and user_id = $2`, [mathematics.id, student]));
  const prefs = await asUser(db, student, (d) => d.query(`select notify_level from public.community_members where community_id = $1`, [mathematics.id]));
  assert.equal(prefs.rows[0].notify_level, 'none');
});

test('members cannot forge messages, pins, reactions or read-state for other people', async () => {
  const { db, student, other, general } = await setup();
  for (const u of [student, other]) await asUser(db, u, (d) => d.query(`select public.community_join($1)`, [general.id]));
  await asUser(db, other, (d) => d.query(`select public.community_send_message($1, $2)`, [general.general_channel, 'from other']));

  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_messages (community_id, channel_id, author_id, content) values ($1, $2, $3, 'spoof')`, [general.id, general.general_channel, other], ['42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_messages (community_id, channel_id, author_id, content, is_pinned) values ($1, $2, $3, 'pinned by me', true)`, [general.id, general.general_channel, student], ['42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_messages (community_id, channel_id, author_id, content, is_announcement) values ($1, $2, $3, 'fake announcement', true)`, [general.id, general.general_channel, student], ['42501']));
  // community_id must match the channel's community
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_messages (community_id, channel_id, author_id, content) values ($1::uuid, $2, $3, 'wrong community')`,
    ['00000000-0000-0000-0000-000000000001', general.general_channel, student], ['23514', '42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_channel_reads (channel_id, user_id, last_read_message_id) values ($1, $2, 5)`, [general.general_channel, other], ['42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_reactions (message_id, user_id, emoji) select id, $1::uuid, '👍' from public.community_messages limit 1`, [other], ['42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_mod_actions (community_id, actor_id, action) values ($1, $2, 'ban_member')`, [general.id, student], ['42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_bans (community_id, user_id) values ($1, $2)`, [general.id, other], ['42501']));
  // UPDATEs are silently filtered to zero rows by the admin-only policies.
  const renamed = await asUser(db, student, (d) => d.query(`update public.communities set name = 'Hacked' where id = $1`, [general.id]));
  assert.equal(renamed.affectedRows ?? renamed.rowCount, 0);
  const locked = await asUser(db, student, (d) => d.query(`update public.community_channels set is_locked = true where id = $1`, [general.general_channel]));
  assert.equal(locked.affectedRows ?? locked.rowCount, 0);
  const intact = await asAdmin(db, (d) => d.query(`select name from public.communities where id = $1`, [general.id]));
  assert.equal(intact.rows[0].name, 'General Community');
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_live_sessions (community_id, title, room_name, starts_at) values ($1, 'My room', 'hack-1', now())`, [general.id], ['42501']));
});

test('service-role-only functions cannot be executed by authenticated users', async () => {
  const { db, student, general } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_notification_job_create('announcement', $1, '{}'::jsonb)`, [general.id], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select public.community_notification_job_process($1)`, ['00000000-0000-0000-0000-000000000001'], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select public.community_backfill_default_memberships()`, [], ['42501']));
  await asUser(db, student, (d) => expectError(d, `select * from public.community_notification_jobs`, [], ['42501']));
  // The student was auto-joined at signup; simulate a legacy account by removing that row.
  await asService(db, (d) => d.query(`delete from public.community_members where user_id = $1`, [student]));
  const backfill = await asService(db, (d) => d.query(`select public.community_backfill_default_memberships() as n`));
  assert.equal(backfill.rows[0].n, 1, 'legacy student is pre-joined to General');
  const again = await asService(db, (d) => d.query(`select public.community_backfill_default_memberships() as n`));
  assert.equal(again.rows[0].n, 0, 'backfill is idempotent');
});

test('archived communities disappear from the directory for students but stay visible to staff', async () => {
  const { db, student, tutor, general } = await setup();
  await asAdmin(db, (d) => d.query(`update public.communities set is_archived = true where id = $1`, [general.id]));
  const asStudent = await asUser(db, student, (d) => d.query(`select count(*)::int as n from public.communities`));
  assert.equal(asStudent.rows[0].n, 6);
  const asTutor = await asUser(db, tutor, (d) => d.query(`select count(*)::int as n from public.communities`));
  assert.equal(asTutor.rows[0].n, 7);
  await asUser(db, student, (d) => expectError(d, `select public.community_join($1)`, [general.id], ['P0002']));
});

// ---------------------------------------------------------------------------
// Hardening shipped 2027-01-01: mass mentions, mutes and read receipts cannot
// be forged through direct table writes.
// ---------------------------------------------------------------------------
test('members cannot forge @everyone or @group rows by inserting messages directly', async () => {
  const { db, student, general } = await setup();
  const channelId = general.general_channel;
  const base = { community_id: general.id, channel_id: channelId, author_id: student, content: 'hi' };
  // Control: an ordinary direct insert is allowed (the RPC path is preferred
  // but plain inserts are a supported fallback).
  await asUser(db, student, (d) => d.query(
    `insert into public.community_messages (community_id, channel_id, author_id, content) values ($1, $2, $3, 'plain')`,
    [base.community_id, base.channel_id, base.author_id]));
  // Forging a mass mention through the table must be rejected by policy.
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_messages (community_id, channel_id, author_id, content, mention_all) values ($1, $2, $3, 'hi', true)`,
    [base.community_id, base.channel_id, base.author_id], ['42501']));
  await asUser(db, student, (d) => expectError(d,
    `insert into public.community_messages (community_id, channel_id, author_id, content, mention_group_ids) values ($1, $2, $3, 'hi', $4::uuid[])`,
    [base.community_id, base.channel_id, base.author_id, ['00000000-0000-0000-0000-000000000000']], ['42501']));
});

test('a muted member cannot lift their own mute with a direct UPDATE', async () => {
  const { db, student, tutor, general } = await setup();
  await asUser(db, tutor, (d) => d.query(`select public.community_mute_member($1, $2, 60, 'spam')`, [general.id, student]));
  const muted = await asAdmin(db, (d) => d.query(`select muted_until is not null as m from public.community_members where community_id = $1 and user_id = $2`, [general.id, student]));
  assert.equal(muted.rows[0].m, true);
  // Before the fix this UPDATE silently succeeded and fully voided the mute.
  await asUser(db, student, (d) => expectError(d,
    `update public.community_members set muted_until = null, mute_reason = '' where community_id = $1 and user_id = $2`,
    [general.id, student], ['42501']));
  const still = await asAdmin(db, (d) => d.query(`select muted_until is not null as m from public.community_members where community_id = $1 and user_id = $2`, [general.id, student]));
  assert.equal(still.rows[0].m, true, 'the mute survives');
  // Moderators still manage mutes through the RPC.
  await asUser(db, tutor, (d) => d.query(`select public.community_unmute_member($1, $2)`, [general.id, student]));
  const unmuted = await asAdmin(db, (d) => d.query(`select muted_until is not null as m from public.community_members where community_id = $1 and user_id = $2`, [general.id, student]));
  assert.equal(unmuted.rows[0].m, false);
});
