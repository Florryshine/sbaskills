// Polls & voting and @mentions (individual, @everyone, groups): authorisation,
// one ballot per member, results visibility, open/closed state, mass-mention
// restrictions and the notification job audience.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asUser, asAnon, asService, asAdmin, createUser, expectError } from './helpers/db.mjs';

async function setup() {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Ada Student' });
  const other = await createUser(db, { name: 'Bayo Other' });
  const third = await createUser(db, { name: 'Chika Third' });
  const tutor = await createUser(db, { name: 'Tutor Tunde', role: 'tutor' });
  const general = (await asAdmin(db, (d) =>
    d.query(`select c.id, c.announcements, c.general, c.questions, c.live from (select x.id,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'announcements') as announcements,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'general') as general,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'questions') as questions,
        (select id from public.community_channels ch where ch.community_id = x.id and ch.slug = 'live') as live
      from public.communities x where x.slug = 'general') c`)
  )).rows[0];
  const createPoll = (user, opts = {}) =>
    asUser(db, user, (d) => d.query(
      `select public.community_poll_create($1, $2, $3::text[], $4, $5, $6) as r`,
      [opts.channelId || general.general, opts.question || 'Which topic should we revise next?', opts.options || ['Waves', 'Optics', 'Electricity'],
        opts.maxChoices || 1, opts.resultsVisibility || 'after_vote', opts.closesAt || null],
    )).then((r) => r.rows[0]?.r);
  const vote = (user, pollId, optionIds) =>
    asUser(db, user, (d) => d.query(`select public.community_poll_vote($1, $2::smallint[]) as r`, [pollId, optionIds])).then((r) => r.rows[0].r);
  const send = (user, content, extra = {}) =>
    asUser(db, user, (d) => d.query(
      `select public.community_send_message($1, $2, '[]'::jsonb, $3, $4::uuid[], null, $5, $6::uuid[]) as r`,
      [extra.channelId || general.general, content, extra.replyToId || null, extra.mentions || [], Boolean(extra.mentionAll), extra.mentionGroupIds || []],
    )).then((r) => r.rows[0].r);
  return { db, student, other, third, tutor, general, createPoll, vote, send };
}

// ---------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------

test('polls: only tutors/admins create them; question and options are validated', async () => {
  const { db, student, tutor, general, createPoll } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_create($1, 'Best topic?', $2::text[])`, [general.general, ['A', 'B']], ['42501']));
  await asAnon(db, (d) => expectError(d, `select public.community_poll_create($1, 'Best topic?', $2::text[])`, [general.general, ['A', 'B']], ['42501']));

  await asUser(db, tutor, (d) => expectError(d, `select public.community_poll_create($1, $2, $3::text[])`, [general.general, 'Best topic?', ['Only one']], ['22023']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_poll_create($1, $2, $3::text[])`, [general.general, 'Best topic?', ['Same', 'same']], ['22023']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_poll_create($1, $2, $3::text[], 3)`, [general.general, 'Best topic?', ['A', 'B']], ['22023']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_poll_create($1, $2, $3::text[])`, [general.general, 'ab', ['A', 'B']], ['22023']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_poll_create($1, $2, $3::text[], 1, 'after_vote', now() - interval '1 hour')`, [general.general, 'Best topic?', ['A', 'B']], ['22023']));

  const created = await createPoll(tutor, { options: ['  Waves  ', 'Optics'] });
  assert.equal(created.poll.question, 'Which topic should we revise next?');
  assert.deepEqual(created.poll.options, ['Waves', 'Optics'], 'options are trimmed');
  assert.equal(created.poll.status, 'open');
  assert.equal(created.poll.can_manage, true);
  // The poll is carried by a normal message in the channel.
  const rows = await asUser(db, student, (d) => d.query(`select content, poll from public.community_messages_list($1)`, [general.general]));
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0].content, 'Which topic should we revise next?');
  assert.equal(rows.rows[0].poll.id, created.poll.id);
  assert.equal(rows.rows[0].poll.total_votes, 0);
});

test('polls: single choice — one ballot per member, a second vote replaces the first', async () => {
  const { db, student, other, tutor, createPoll, vote } = await setup();
  const { poll } = await createPoll(tutor);
  const first = await vote(student, poll.id, [0]);
  assert.deepEqual(first.poll.my_choices, [0]);
  assert.equal(first.poll.total_votes, 1);
  assert.deepEqual(first.poll.vote_counts, { 0: 1 });

  const again = await vote(student, poll.id, [1]);
  assert.equal(again.poll.total_votes, 1, 'voting again does not add a ballot');
  assert.deepEqual(again.poll.vote_counts, { 0: 0, 1: 1 });

  await vote(other, poll.id, [1]);
  const ballots = await asAdmin(db, (d) => d.query(`select count(*)::int as n from public.community_poll_votes where poll_id = $1`, [poll.id]));
  assert.equal(ballots.rows[0].n, 2);
  const stored = await asAdmin(db, (d) => d.query(`select total_votes, vote_counts from public.community_polls where id = $1`, [poll.id]));
  assert.equal(stored.rows[0].total_votes, 2);
  assert.equal(stored.rows[0].vote_counts['1'], 2);

  // Ballots are private: a member only sees their own row.
  const visible = await asUser(db, student, (d) => d.query(`select user_id from public.community_poll_votes where poll_id = $1`, [poll.id]));
  assert.deepEqual(visible.rows.map((r) => r.user_id), [student]);
});

test('polls: multiple choice respects max_choices and rejects duplicate or unknown options', async () => {
  const { db, student, tutor, createPoll, vote } = await setup();
  const { poll } = await createPoll(tutor, { options: ['A', 'B', 'C'], maxChoices: 2 });
  assert.equal(poll.max_choices, 2);
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [0, 1, 2]], ['22023']));
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [1, 1]], ['22023']));
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [5]], ['22023']));
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, []], ['22023']));

  const r = await vote(student, poll.id, [0, 2]);
  assert.deepEqual(r.poll.my_choices, [0, 2]);
  assert.deepEqual(r.poll.vote_counts, { 0: 1, 2: 1 });
  assert.equal(r.poll.total_votes, 1);
});

test('polls: results visibility (after vote / always / when closed) and closed polls stop voting', async () => {
  const { db, student, other, tutor, createPoll, vote } = await setup();

  const afterVote = (await createPoll(tutor, { resultsVisibility: 'after_vote' })).poll;
  const beforeVoting = await asUser(db, student, (d) => d.query(`select poll->'vote_counts' as counts from public.community_messages_list($1)`, [afterVote.channel_id]));
  assert.equal(beforeVoting.rows[0].counts, null, 'members do not see results before voting');
  assert.equal((await vote(student, afterVote.id, [0])).poll.vote_counts['0'], 1, 'results appear after voting');

  const always = (await createPoll(tutor, { resultsVisibility: 'always', question: 'Visible results poll?' })).poll;
  const visibleEarly = await asUser(db, other, (d) => d.query(`select poll->'vote_counts' as counts from public.community_message_view where poll->>'id' = $1`, [always.id]));
  assert.deepEqual(visibleEarly.rows[0].counts, {});

  const hidden = (await createPoll(tutor, { resultsVisibility: 'when_closed', question: 'Hidden until closed poll?' })).poll;
  await vote(student, hidden.id, [1]);
  const stillHidden = await asUser(db, student, (d) => d.query(`select poll->'vote_counts' as counts from public.community_message_view where poll->>'id' = $1`, [hidden.id]));
  assert.equal(stillHidden.rows[0].counts, null, '"when closed" hides results even from voters while open');

  // Only staff close/reopen polls; a closed poll refuses votes and shows results to everyone.
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_set_status($1, 'closed')`, [hidden.id], ['42501']));
  const closed = await asUser(db, tutor, (d) => d.query(`select public.community_poll_set_status($1, 'closed') as r`, [hidden.id]));
  assert.equal(closed.rows[0].r.poll.status, 'closed');
  await asUser(db, other, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [hidden.id, [0]], ['SB007']));
  const nowVisible = await asUser(db, other, (d) => d.query(`select poll->'vote_counts' as counts from public.community_message_view where poll->>'id' = $1`, [hidden.id]));
  assert.deepEqual(nowVisible.rows[0].counts, { 1: 1 });

  const reopened = await asUser(db, tutor, (d) => d.query(`select public.community_poll_set_status($1, 'open') as r`, [hidden.id]));
  assert.equal(reopened.rows[0].r.poll.status, 'open');
  assert.equal((await vote(other, hidden.id, [0])).poll.total_votes, 2);
});

test('polls: the closing time closes a poll automatically; only staff can change poll settings', async () => {
  const { db, student, tutor, createPoll, vote } = await setup();
  const { poll } = await createPoll(tutor, { closesAt: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
  assert.equal(poll.status, 'open');
  // Move the deadline into the past (service role) to simulate time passing.
  await asService(db, (d) => d.query(`update public.community_polls set closes_at = now() - interval '1 minute' where id = $1`, [poll.id]));
  const state = await asUser(db, student, (d) => d.query(`select poll->>'status' as status, poll->'vote_counts' as counts from public.community_message_view where poll->>'id' = $1`, [poll.id]));
  assert.equal(state.rows[0].status, 'closed');
  assert.deepEqual(state.rows[0].counts, {}, 'closed polls show results to everyone');
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [0]], ['SB007']));
  // A direct table write cannot vote on a closed poll either.
  await asUser(db, student, (d) => expectError(d, `insert into public.community_poll_votes (poll_id, user_id, option_ids) values ($1, $2, '{0}'::smallint[])`, [poll.id, student], ['SB007']));

  // Question and options are fixed; counts are system-maintained.
  await asUser(db, tutor, (d) => expectError(d, `update public.community_polls set question = 'Changed?' where id = $1`, [poll.id], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `update public.community_polls set total_votes = 99 where id = $1`, [poll.id], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `insert into public.community_polls (community_id, channel_id, message_id, question, options) values ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000', 999999999, 'Direct insert poll?', '["a","b"]')`, [], ['23503']));
  void vote;
});

test('polls: outsiders, banned members and anonymous callers cannot vote; live chat refuses polls', async () => {
  const { db, student, tutor, general, createPoll, vote } = await setup();
  const outsider = await createUser(db, { name: 'Outsider Zed' });
  const { poll } = await createPoll(tutor);
  // New students are auto-joined to General, so leave it first.
  await asUser(db, outsider, (d) => d.query(`select public.community_leave($1)`, [general.id]));
  // (A non-member cannot even see the poll, so "not found" and "not allowed" are both fine answers.)
  await asUser(db, outsider, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [0]], ['42501', 'P0002']));
  await asUser(db, outsider, (d) => expectError(d, `insert into public.community_poll_votes (poll_id, user_id, option_ids) values ($1, $2, '{0}'::smallint[])`, [poll.id, outsider], ['42501']));
  await asAnon(db, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [0]], ['42501']));
  // Anonymous callers have no table privileges at all: the query itself is refused.
  await asAnon(db, (d) => expectError(d, `select * from public.community_polls`, [], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_poll_votes`, [], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_message_view`, [], ['42501']));

  const admin = await createUser(db, { name: 'Admin Ayo', role: 'admin' });
  await asUser(db, admin, (d) => d.query(`select public.community_ban_member($1, $2, 'test', 1)`, [general.id, student]));
  // A banned member loses read access, so the poll is simply not visible to them.
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, $2::smallint[])`, [poll.id, [0]], ['42501', 'P0002']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_poll_create($1, 'Live poll?', $2::text[])`, [general.live, ['A', 'B']], ['22023']));
});

// ---------------------------------------------------------------------------
// Individual mentions
// ---------------------------------------------------------------------------

test('mentions: individual mentions store names for highlighting and stay capped at ten', async () => {
  const { db, student, other, general, send } = await setup();
  const r = await send(student, 'Thanks @Bayo Other!', { mentions: [other] });
  assert.deepEqual(r.mention_user_ids, [other]);
  const row = await asUser(db, other, (d) => d.query(`select mention_names, mention_all, mention_groups from public.community_message_view where id = $1`, [r.message.id]));
  assert.deepEqual(row.rows[0].mention_names, [{ user_id: other, name: 'Bayo Other' }]);
  assert.equal(row.rows[0].mention_all, false);
  assert.deepEqual(row.rows[0].mention_groups, []);

  const tooMany = Array.from({ length: 11 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`);
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, 'hi', '[]'::jsonb, null, $2::uuid[])`, [general.general, tooMany], ['22023']));

  // Mentions cannot be added or removed after posting (even by the author or a moderator).
  await asUser(db, student, (d) => expectError(d, `update public.community_messages set mention_all = true where id = $1`, [r.message.id], ['42501']));
});

test('mentions: @everyone is for tutors/admins only and is rate limited per tutor', async () => {
  const { db, student, other, tutor, general, send } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, 'Listen up @everyone', '[]'::jsonb, null, '{}'::uuid[], null, true, '{}'::uuid[])`, [general.general], ['SB005']));

  const r = await send(tutor, 'Revision class at 4pm @everyone', { mentionAll: true });
  assert.equal(r.mention_all, true);
  const row = await asUser(db, other, (d) => d.query(`select mention_all, mention_group_ids from public.community_message_view where id = $1`, [r.message.id]));
  assert.equal(row.rows[0].mention_all, true);

  // The same tutor must wait; another tutor is independent.
  await asUser(db, tutor, (d) => expectError(d, `select public.community_send_message($1, 'Again @everyone', '[]'::jsonb, null, '{}'::uuid[], null, true, '{}'::uuid[])`, [general.general], ['SB006']));
  const tutor2 = await createUser(db, { name: 'Tutor Ngozi', role: 'tutor' });
  assert.equal((await send(tutor2, 'Hello @everyone', { mentionAll: true })).mention_all, true);

  // Without the flag the text is just text: no mass mention is recorded.
  const plain = await send(tutor, 'The word @everyone here is plain text');
  assert.equal(plain.mention_all, false);
  await asUser(db, tutor, (d) => expectError(d, `select public.community_send_message($1, 'x @group', '[]'::jsonb, null, '{}'::uuid[], null, false, $2::uuid[])`, [general.general, ['11111111-1111-1111-1111-111111111111']], ['22023']));
});

// ---------------------------------------------------------------------------
// Mention groups
// ---------------------------------------------------------------------------

test('mention groups: staff manage them, members join open groups, counts stay right', async () => {
  const { db, student, other, third, tutor, general } = await setup();
  await asUser(db, student, (d) => expectError(d, `select public.community_mention_group_create($1, 'SS2 Science')`, [general.id], ['42501']));
  const groupId = (await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_create($1, $2, 'Second year science students') as id`, [general.id, 'SS2 Science']))).rows[0].id;
  assert.ok(groupId);
  await asUser(db, tutor, (d) => expectError(d, `select public.community_mention_group_create($1, 'ss2 science')`, [general.id], ['23505']));

  const list0 = await asUser(db, student, (d) => d.query(`select * from public.community_mention_group_list($1)`, [general.id]));
  assert.equal(list0.rows.length, 1);
  assert.equal(list0.rows[0].name, 'SS2 Science');
  assert.equal(list0.rows[0].member_count, 0);
  assert.equal(list0.rows[0].joined_by_me, false);
  assert.equal(list0.rows[0].can_manage, false);

  assert.equal((await asUser(db, student, (d) => d.query(`select public.community_mention_group_join($1) as s`, [groupId]))).rows[0].s, 'active');
  assert.equal((await asUser(db, other, (d) => d.query(`select public.community_mention_group_join($1) as s`, [groupId]))).rows[0].s, 'active');
  const count = await asAdmin(db, (d) => d.query(`select member_count from public.community_mention_groups where id = $1`, [groupId]));
  assert.equal(count.rows[0].member_count, 2);
  assert.equal((await asUser(db, student, (d) => d.query(`select joined_by_me, my_status from public.community_mention_group_list($1)`, [general.id]))).rows[0].joined_by_me, true);

  await asUser(db, other, (d) => d.query(`select public.community_mention_group_leave($1)`, [groupId]));
  assert.equal((await asAdmin(db, (d) => d.query(`select member_count from public.community_mention_groups where id = $1`, [groupId]))).rows[0].member_count, 1);

  // Staff add and remove members; students cannot.
  await asUser(db, student, (d) => expectError(d, `select public.community_mention_group_set_member($1, $2, true)`, [groupId, third], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_set_member($1, $2, true)`, [groupId, third]));
  const members = await asUser(db, tutor, (d) => d.query(`select user_name from public.community_mention_group_member_list($1) order by user_name`, [groupId]));
  assert.deepEqual(members.rows.map((r) => r.user_name), ['Ada Student', 'Chika Third']);
  assert.equal((await asUser(db, student, (d) => d.query(`select * from public.community_mention_group_member_list($1)`, [groupId]))).rows.length, 0, 'the member list is staff-only');
  await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_set_member($1, $2, false)`, [groupId, third]));
  assert.equal((await asAdmin(db, (d) => d.query(`select member_count from public.community_mention_groups where id = $1`, [groupId]))).rows[0].member_count, 1);

  // Approval groups: self-join creates a pending request that only staff approve.
  const approvalId = (await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_create($1, 'Prefects', '', 'approval') as id`, [general.id]))).rows[0].id;
  assert.equal((await asUser(db, other, (d) => d.query(`select public.community_mention_group_join($1) as s`, [approvalId]))).rows[0].s, 'pending');
  assert.equal((await asAdmin(db, (d) => d.query(`select member_count from public.community_mention_groups where id = $1`, [approvalId]))).rows[0].member_count, 0);
  // A pending member cannot approve themselves (row-level security silently filters the update).
  await asUser(db, other, (d) => d.query(`update public.community_mention_group_members set status = 'active' where group_id = $1`, [approvalId]));
  assert.equal((await asAdmin(db, (d) => d.query(`select status from public.community_mention_group_members where group_id = $1 and user_id = $2`, [approvalId, other]))).rows[0].status, 'pending');
  await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_set_member($1, $2, true)`, [approvalId, other]));
  assert.equal((await asAdmin(db, (d) => d.query(`select member_count from public.community_mention_groups where id = $1`, [approvalId]))).rows[0].member_count, 1);

  // Non-members of the community cannot join; anonymous callers see nothing.
  const outsider = await createUser(db, { name: 'Outsider Zed' });
  await asUser(db, outsider, (d) => d.query(`select public.community_leave($1)`, [general.id]));
  await asUser(db, outsider, (d) => expectError(d, `select public.community_mention_group_join($1)`, [groupId], ['P0002', '42501']));
  await asUser(db, outsider, (d) => expectError(d, `insert into public.community_mention_group_members (group_id, user_id) values ($1, $2)`, [groupId, outsider], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_mention_groups`, [], ['42501']));
  await asAnon(db, (d) => expectError(d, `select * from public.community_mention_group_members`, [], ['42501']));

  // Only staff rename or delete groups.
  await asUser(db, student, (d) => expectError(d, `select public.community_mention_group_update($1, 'Renamed')`, [groupId], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_update($1, $2)`, [groupId, 'SS2 Science Club']));
  const renamed = await asUser(db, student, (d) => d.query(`select id, name from public.community_mention_group_list($1)`, [general.id]));
  assert.equal(renamed.rows.find((r) => r.id === groupId)?.name, 'SS2 Science Club', JSON.stringify(renamed.rows));
  await asUser(db, student, (d) => expectError(d, `select public.community_mention_group_delete($1)`, [groupId], ['42501']));
  await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_delete($1)`, [approvalId]));
  assert.equal((await asUser(db, student, (d) => d.query(`select * from public.community_mention_group_list($1)`, [general.id]))).rows.length, 1);
});

test('mentions: @group is staff-only and names the group in the message row', async () => {
  const { db, student, other, tutor, general, send } = await setup();
  const groupId = (await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_create($1, 'SS2 Science') as id`, [general.id]))).rows[0].id;
  await asUser(db, student, (d) => d.query(`select public.community_mention_group_join($1)`, [groupId]));
  await asUser(db, other, (d) => d.query(`select public.community_mention_group_join($1)`, [groupId]));

  await asUser(db, student, (d) => expectError(d, `select public.community_send_message($1, 'Hi @SS2 Science', '[]'::jsonb, null, '{}'::uuid[], null, false, $2::uuid[])`, [general.general, [groupId]], ['SB005']));

  const r = await send(tutor, 'Lab practical moved to Friday @SS2 Science', { mentionGroupIds: [groupId] });
  assert.deepEqual(r.mention_group_ids, [groupId]);
  assert.equal(r.mention_all, false);
  const row = await asUser(db, other, (d) => d.query(`select mention_groups, mention_group_ids from public.community_message_view where id = $1`, [r.message.id]));
  assert.deepEqual(row.rows[0].mention_groups, [{ id: groupId, name: 'SS2 Science' }]);
  assert.deepEqual(row.rows[0].mention_group_ids, [groupId]);
});

test('mentions: unread mention badges include @everyone and group mentions for the people they target', async () => {
  const { db, student, other, third, tutor, general, send } = await setup();
  const groupId = (await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_create($1, 'SS2 Science') as id`, [general.id]))).rows[0].id;
  await asUser(db, student, (d) => d.query(`select public.community_mention_group_join($1)`, [groupId]));
  // Mark everything so far as read.
  for (const user of [student, other, third]) await asUser(db, user, (d) => d.query(`select public.community_channel_mark_read($1, 999999999)`, [general.general]));

  await send(tutor, 'Group message @SS2 Science', { mentionGroupIds: [groupId] });
  const mentions = async (user) => (await asUser(db, user, (d) => d.query(`select mention_count from public.community_unread_summary() where channel_id = $1`, [general.general]))).rows[0].mention_count;
  assert.equal(await mentions(student), 1, 'group member sees the group mention');
  assert.equal(await mentions(other), 0, 'non-members do not');
  assert.equal(await mentions(tutor), 0, 'the author does not');

  // Cooldown: two minutes must pass between one tutor's mass mentions.
  const tutor2 = await createUser(db, { name: 'Tutor Ngozi', role: 'tutor' });
  await send(tutor2, 'General announcement @everyone', { mentionAll: true });
  assert.equal(await mentions(student), 2);
  assert.equal(await mentions(other), 1, '@everyone reaches every member');
  assert.equal(await mentions(third), 1);

  // Reading the channel clears the badge.
  await asUser(db, other, (d) => d.query(`select public.community_channel_mark_read($1, 999999999)`, [general.general]));
  assert.equal(await mentions(other), 0);
});

test('notifications: @everyone and @group use the chunked job and respect "none" preferences', async () => {
  const { db, student, other, third, tutor, general } = await setup();
  const groupId = (await asUser(db, tutor, (d) => d.query(`select public.community_mention_group_create($1, 'SS2 Science') as id`, [general.id]))).rows[0].id;
  await asUser(db, student, (d) => d.query(`select public.community_mention_group_join($1)`, [groupId]));
  await asUser(db, third, (d) => d.query(`select public.community_mention_group_join($1)`, [groupId]));
  await asAdmin(db, (d) => d.query(`update public.community_members set notify_level = 'none' where community_id = $1 and user_id = $2`, [general.id, third]));

  const everyoneJob = (await asService(db, (d) => d.query(
    `select public.community_notification_job_create('mention', $1, $2::jsonb) as id`,
    [general.id, JSON.stringify({ type: 'COMMUNITY_MENTION', title: 'Tutor Tunde mentioned everyone', body: 'Revision at 4pm', action_url: '/community/general/c/general?m=1', dedupe_key: 'community-mention:1', notify_filter: 'everyone' })],
  ))).rows[0].id;
  const total = await asService(db, (d) => d.query(`select total_count from public.community_notification_jobs where id = $1`, [everyoneJob]));
  assert.equal(total.rows[0].total_count, 2, 'three student members, minus the member who opted out of notifications');
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 2)`, [everyoneJob]));
  const rows = await asService(db, (d) => d.query(`select user_id from public.student_notifications where type = 'COMMUNITY_MENTION' and metadata->>'dedupe_key' = 'community-mention:1' order by user_id`));
  assert.deepEqual(rows.rows.map((r) => r.user_id).sort(), [student, other].sort(), 'the opted-out member gets nothing');
  // Re-processing is idempotent.
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1)`, [everyoneJob]));
  assert.equal((await asService(db, (d) => d.query(`select count(*)::int as n from public.student_notifications where metadata->>'dedupe_key' = 'community-mention:1'`))).rows[0].n, 2);

  const groupJob = (await asService(db, (d) => d.query(
    `select public.community_notification_job_create('mention', $1, $2::jsonb) as id`,
    [general.id, JSON.stringify({ type: 'COMMUNITY_MENTION', title: 'Tutor Tunde mentioned SS2 Science', body: 'Lab on Friday', action_url: '/community/general/c/general?m=2', dedupe_key: 'community-mention:2', notify_filter: `group:${groupId}` })],
  ))).rows[0].id;
  assert.equal((await asService(db, (d) => d.query(`select total_count from public.community_notification_jobs where id = $1`, [groupJob]))).rows[0].total_count, 1, 'only group members with notifications on');
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1)`, [groupJob]));
  const groupRows = await asService(db, (d) => d.query(`select user_id from public.student_notifications where metadata->>'dedupe_key' = 'community-mention:2'`));
  assert.deepEqual(groupRows.rows.map((r) => r.user_id), [student]);

  // A request may process only a few batches; the job runner finishes the rest.
  const partialJob = (await asService(db, (d) => d.query(
    `select public.community_notification_job_create('mention', $1, $2::jsonb) as id`,
    [general.id, JSON.stringify({ type: 'COMMUNITY_MENTION', title: 'Partial', body: '', action_url: '/x', dedupe_key: 'community-mention:3', notify_filter: 'everyone' })],
  ))).rows[0].id;
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 1, 1)`, [partialJob]));
  const mid = await asService(db, (d) => d.query(`select status, processed_count from public.community_notification_jobs where id = $1`, [partialJob]));
  assert.deepEqual({ ...mid.rows[0] }, { status: 'running', processed_count: 1 });
  await asService(db, (d) => d.query(`select public.community_notification_job_process($1, 500)`, [partialJob]));
  const done = await asService(db, (d) => d.query(`select status, processed_count from public.community_notification_jobs where id = $1`, [partialJob]));
  assert.deepEqual({ ...done.rows[0] }, { status: 'done', processed_count: 2 });

  // Clients can never create or run jobs themselves.
  await asUser(db, tutor, (d) => expectError(d, `select public.community_notification_job_create('mention', $1, '{}'::jsonb)`, [general.id], ['42501']));
  await asUser(db, tutor, (d) => expectError(d, `select public.community_notification_job_process($1)`, [everyoneJob], ['42501']));
});

// ---------------------------------------------------------------------------
// Regression: results must MERGE across ballots and expired polls must be
// reopenable (both shipped broken on 2027-01-01).
// ---------------------------------------------------------------------------
test('poll results merge across ballots: untouched options keep their counts', async () => {
  const { db, student, other, third, tutor, createPoll, vote } = await setup();
  const { poll } = await createPoll(tutor, { resultsVisibility: 'always', question: 'Which revision topic?' });
  await vote(student, poll.id, [0]);
  await vote(other, poll.id, [1]);
  // The old trigger rebuilt vote_counts from only the current ballot's
  // options: this exact sequence produced {"1":1} - option 0's vote vanished.
  let state = await asUser(db, third, (d) => d.query(`select public.community_poll_state($1) as s`, [poll.id]));
  assert.deepEqual(state.rows[0].s.vote_counts, { '0': 1, '1': 1 });
  assert.equal(state.rows[0].s.total_votes, 2);

  // A voter switching options must not corrupt the other option's count.
  await vote(other, poll.id, [0]);
  state = await asUser(db, third, (d) => d.query(`select public.community_poll_state($1) as s`, [poll.id]));
  assert.deepEqual(state.rows[0].s.vote_counts, { '0': 2, '1': 0 });
  assert.equal(state.rows[0].s.total_votes, 2, 'changing a vote does not add a ballot');

  // Counts survive a fresh read (persistence, not in-memory state).
  const stored = await asAdmin(db, (d) => d.query(`select vote_counts, total_votes from public.community_polls where id = $1`, [poll.id]));
  assert.deepEqual(stored.rows[0].vote_counts, { '0': 2, '1': 0 });
  assert.equal(stored.rows[0].total_votes, 2);
});

test('an expired poll can genuinely be reopened and closes on time', async () => {
  const { db, student, tutor, createPoll, vote } = await setup();
  const { poll } = await createPoll(tutor, { closesAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(), resultsVisibility: 'always', question: 'Reopen me?' });
  await asService(db, (d) => d.query(`update public.community_polls set closes_at = now() - interval '1 minute' where id = $1`, [poll.id]));
  let state = await asUser(db, student, (d) => d.query(`select public.community_poll_state($1) as s`, [poll.id]));
  assert.equal(state.rows[0].s.status, 'closed', 'deadline in the past closes the poll');
  await asUser(db, student, (d) => expectError(d, `select public.community_poll_vote($1, '{0}'::smallint[])`, [poll.id], ['SB007']));

  // Reopen used to be a silent no-op (closes_at stayed in the past).
  const reopened = await asUser(db, tutor, (d) => d.query(`select public.community_poll_set_status($1, 'open') as r`, [poll.id]));
  assert.equal(reopened.rows[0].r.poll.status, 'open');
  assert.equal(reopened.rows[0].r.poll.closes_at, null, 'reopening clears the expired deadline');
  state = await asUser(db, student, (d) => d.query(`select public.community_poll_state($1) as s`, [poll.id]));
  assert.equal(state.rows[0].s.status, 'open');
  assert.equal((await vote(student, poll.id, [0])).poll.total_votes, 1);
});

test('batched poll states return the caller-specific view for catch-up refreshes', async () => {
  const { db, student, tutor, createPoll, vote } = await setup();
  const a = await createPoll(tutor, { question: 'Batch poll one?' });
  const b = await createPoll(tutor, { question: 'Batch poll two?' });
  await vote(student, a.poll.id, [0]);
  const states = await asUser(db, student, (d) => d.query(`select public.community_poll_states($1::uuid[]) as s`, [[a.poll.id, b.poll.id]]));
  const list = states.rows[0].s;
  assert.equal(list.length, 2);
  const mine = list.find((p) => p.id === a.poll.id);
  const notMine = list.find((p) => p.id === b.poll.id);
  assert.equal(mine.has_voted, true);
  assert.deepEqual(mine.my_choices, [0]);
  assert.equal(notMine.has_voted, false);
  assert.equal(notMine.can_manage, false, 'a student never receives staff controls');
  // An empty request is fine.
  const empty = await asUser(db, student, (d) => d.query(`select public.community_poll_states('{}'::uuid[]) as s`));
  assert.deepEqual(empty.rows[0].s, []);
});
