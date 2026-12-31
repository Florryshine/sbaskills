import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, asService, asAdmin, asUser, createUser } from './helpers/db.mjs';

async function createIntent(db, reference, userId, amount = 200000, duration = 30) {
  await asService(db, (d) => d.query(
    `insert into public.premium_payment_intents (paystack_reference, user_id, plan_slug, amount_kobo, duration_days) values ($1, $2, 'monthly', $3, $4)`,
    [reference, userId, amount, duration]
  ));
}

test('premium plan is seeded at ₦2,000 for 30 days and has a dedicated community', async () => {
  const db = await createTestDb();
  const result = await asAdmin(db, (d) => d.query(`
    select p.slug, p.amount_kobo, p.duration_days, c.slug as community_slug
    from public.premium_plans p
    join public.communities c on c.slug = 'premium-class'
    where p.slug = 'monthly'
  `));
  assert.deepEqual(result.rows, [{ slug: 'monthly', amount_kobo: 200000, duration_days: 30, community_slug: 'premium-class' }]);
});

test('verified premium payment grants membership and extends access idempotently', async () => {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Premium Student' });
  await createIntent(db, 'SBAPREMIUM-test-reference-01', student);
  const first = await asService(db, (d) => d.query(
    `select public.premium_fulfil_payment($1, $2, 'monthly', 200000, now()) as result`,
    ['SBAPREMIUM-test-reference-01', student]
  ));
  assert.equal(first.rows[0].result.status, 'active');
  const second = await asService(db, (d) => d.query(
    `select public.premium_fulfil_payment($1, $2, 'monthly', 200000, now()) as result`,
    ['SBAPREMIUM-test-reference-01', student]
  ));
  assert.equal(second.rows[0].result.idempotent, true);
  const counts = await asAdmin(db, (d) => d.query(`
    select (select count(*)::int from public.community_members m join public.communities c on c.id=m.community_id where c.slug='premium-class' and m.user_id=$1 and m.status='active') as members,
           (select count(*)::int from public.premium_payments where paystack_reference='SBAPREMIUM-test-reference-01') as payments
  `, [student]));
  assert.equal(counts.rows[0].members, 1);
  assert.equal(counts.rows[0].payments, 1);
});

test('premium fulfilment rejects an amount that differs from the immutable checkout intent', async () => {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Invalid Student' });
  await createIntent(db, 'SBAPREMIUM-invalid-reference-01', student);
  await assert.rejects(
    asService(db, (d) => d.query(`select public.premium_fulfil_payment('SBAPREMIUM-invalid-reference-01', $1, 'monthly', 100, now())`, [student])),
    /details do not match/i
  );
});

test('only service role can fulfil premium payments', async () => {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Regular Student' });
  await assert.rejects(
    asUser(db, student, (d) => d.query(`select public.premium_fulfil_payment('SBAPREMIUM-forged-reference-01', $1, 'monthly', 200000, now())`, [student])),
    /permission denied/i
  );
});

test('expiry removes only premium community membership and preserves the student account', async () => {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Expired Student' });
  await createIntent(db, 'SBAPREMIUM-expiry-reference-01', student);
  await asService(db, (d) => d.query(`select public.premium_fulfil_payment('SBAPREMIUM-expiry-reference-01', $1, 'monthly', 200000, now())`, [student]));
  await asAdmin(db, (d) => d.query(`update public.premium_subscriptions set expires_at = now() - interval '1 day' where user_id = $1`, [student]));
  const premiumCommunity = await asAdmin(db, (d) => d.query(`select id from public.communities where slug='premium-class'`));
  const accessBeforeCleanup = await asUser(db, student, (d) => d.query(`select public.community_role($1) as role`, [premiumCommunity.rows[0].id]));
  assert.equal(accessBeforeCleanup.rows[0].role, 'none', 'expired subscription loses access even before cron cleanup');
  const result = await asService(db, (d) => d.query(`select public.premium_expire_memberships(now()) as expired`));
  assert.equal(result.rows[0].expired, 1);
  const state = await asAdmin(db, (d) => d.query(`
    select exists(select 1 from public.profiles where id=$1) as profile_exists,
           exists(select 1 from public.community_members m join public.communities c on c.id=m.community_id where c.slug='premium-class' and m.user_id=$1) as premium_member,
           (select status from public.premium_subscriptions where user_id=$1) as subscription_status
  `, [student]));
  assert.equal(state.rows[0].profile_exists, true);
  assert.equal(state.rows[0].premium_member, false);
  assert.equal(state.rows[0].subscription_status, 'expired');
});

test('a separate successful purchase extends an active subscription instead of replacing it', async () => {
  const db = await createTestDb();
  const student = await createUser(db, { name: 'Renewing Student' });
  await createIntent(db, 'SBAPREMIUM-renewal-reference-01', student);
  await createIntent(db, 'SBAPREMIUM-renewal-reference-02', student);
  await asService(db, (d) => d.query(`select public.premium_fulfil_payment('SBAPREMIUM-renewal-reference-01', $1, 'monthly', 200000, now())`, [student]));
  await asService(db, (d) => d.query(`select public.premium_fulfil_payment('SBAPREMIUM-renewal-reference-02', $1, 'monthly', 200000, now())`, [student]));
  const subscription = await asAdmin(db, (d) => d.query(`select expires_at from public.premium_subscriptions where user_id = $1`, [student]));
  assert.ok(new Date(subscription.rows[0].expires_at).getTime() > Date.now() + 59 * 24 * 60 * 60 * 1000);
});
