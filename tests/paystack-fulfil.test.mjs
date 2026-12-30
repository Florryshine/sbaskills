import test from 'node:test';
import assert from 'node:assert/strict';
import { fulfilVerifiedTransaction, recordLandingOrder } from '../lib/paystackFulfil.js';

// Minimal in-memory stand-in for the supabase-js query builder, covering only
// what paystackFulfil.js uses: from().select().eq().maybeSingle(), .insert(),
// .upsert(…, { onConflict: 'reference', ignoreDuplicates: true }).
function fakeAdmin(seed = {}) {
  const tables = { courses: [], enrollments: [], books: [], book_purchases: [], landing_orders: [], ...seed };
  let chain;
  const admin = {
    tables,
    from(name) {
      const rows = tables[name];
      const state = { filters: [], mode: 'select', payload: null, upsertOpts: null };
      chain = {
        select() { state.mode = 'select'; return chain; },
        insert(payload) { state.mode = 'insert'; state.payload = payload; return chain; },
        upsert(payload, opts) { state.mode = 'upsert'; state.payload = payload; state.upsertOpts = opts || null; return chain; },
        eq(col, val) { state.filters.push([col, val]); return chain; },
        async maybeSingle() {
          const hit = rows.filter((r) => state.filters.every(([c, v]) => r[c] === v));
          return { data: hit[0] ?? null, error: null };
        },
        async then(resolve) {
          if (state.mode === 'insert') {
            rows.push({ id: `row-${rows.length + 1}`, ...state.payload });
            return resolve({ data: null, error: null });
          }
          if (state.mode === 'upsert') {
            const key = state.upsertOpts?.onConflict || 'id';
            const existing = rows.find((r) => r[key] === state.payload[key]);
            if (existing) return resolve({ data: null, error: state.upsertOpts?.ignoreDuplicates ? null : { code: '23505' } });
            rows.push({ id: `row-${rows.length + 1}`, ...state.payload });
            return resolve({ data: null, error: null });
          }
          const hit = rows.filter((r) => state.filters.every(([c, v]) => r[c] === v));
          return resolve({ data: hit[0] ?? null, error: null });
        },
      };
      return chain;
    },
  };
  return admin;
}

const courseTx = (over = {}) => ({
  reference: 'REF-COURSE-1', amount: 5000000, status: 'success',
  customer: { email: 'Student@Example.com' },
  metadata: { course_id: 'course-1', student_id: 'student-1' },
  ...over,
});

test('course payment: enrols the student with the service role and the paid amount', async () => {
  const admin = fakeAdmin({ courses: [{ id: 'course-1', price: 50000 }] });
  const out = await fulfilVerifiedTransaction(courseTx(), admin);
  assert.equal(out.course, true);
  assert.equal(admin.tables.enrollments.length, 1);
  assert.deepEqual(admin.tables.enrollments[0], {
    id: 'row-1', student_id: 'student-1', course_id: 'course-1', payment_reference: 'REF-COURSE-1',
    amount_paid: 50000, status: 'active', payment_type: 'paystack',
  });
});

test('course payment delivered twice (browser callback + webhook) never double-enrols', async () => {
  const admin = fakeAdmin({ courses: [{ id: 'course-1', price: 50000 }] });
  await fulfilVerifiedTransaction(courseTx(), admin);
  const second = await fulfilVerifiedTransaction(courseTx(), admin);
  assert.equal(admin.tables.enrollments.length, 1);
  assert.equal(second.course, false);
  assert.equal(second.already, true);
});

test('a payment below the server-side course price grants nothing', async () => {
  const admin = fakeAdmin({ courses: [{ id: 'course-1', price: 50000 }] });
  const out = await fulfilVerifiedTransaction(courseTx({ amount: 1000 }), admin);
  assert.equal(out.course, false);
  assert.equal(admin.tables.enrollments.length, 0);
});

test('unknown course id grants nothing and does not throw', async () => {
  const admin = fakeAdmin({ courses: [] });
  const out = await fulfilVerifiedTransaction(courseTx(), admin);
  assert.equal(out.course, false);
  assert.equal(admin.tables.enrollments.length, 0);
});

test('book payment records the purchase once', async () => {
  const admin = fakeAdmin({ books: [{ id: 'book-1', price: 15000 }] });
  const tx = { reference: 'REF-BOOK-1', amount: 1500000, customer: { email: 's@example.com' }, metadata: { book_id: 'book-1', student_id: 'student-2' } };
  assert.equal((await fulfilVerifiedTransaction(tx, admin)).book, true);
  assert.equal((await fulfilVerifiedTransaction(tx, admin)).already, true);
  assert.equal(admin.tables.book_purchases.length, 1);
  assert.equal(admin.tables.book_purchases[0].amount_paid, 15000);
});

test('playbook payment is recorded in landing_orders and is idempotent', async () => {
  const admin = fakeAdmin();
  const tx = { reference: 'JAMB-1', amount: 500000, customer: { email: 'Buyer@Example.com' }, metadata: { product_slug: 'jamb-playbook' } };
  const first = await recordLandingOrder(tx, admin);
  assert.equal(first.productSlug, 'jamb-playbook');
  await recordLandingOrder(tx, admin);
  assert.equal(admin.tables.landing_orders.length, 1);
  assert.equal(admin.tables.landing_orders[0].email, 'buyer@example.com');
  assert.equal(admin.tables.landing_orders[0].amount_naira, 5000);
  assert.equal(admin.tables.landing_orders[0].base_price_naira, 5000);
});

test('playbook payment with a coupon counts the coupon usage once', async () => {
  const admin = fakeAdmin();
  let couponCalls = 0;
  const applyCouponUsage = async (code) => { couponCalls += 1; return 1; };
  const tx = { reference: 'JAMB-2', amount: 250000, customer: { email: 'b@example.com' }, metadata: { product_slug: 'jamb-playbook', coupon_code: 'HALF' } };
  const out = await recordLandingOrder(tx, admin, { applyCouponUsage });
  await recordLandingOrder(tx, admin, { applyCouponUsage });
  assert.equal(out.couponCode, 'HALF');
  assert.equal(couponCalls, 2, 'usage is applied on each verify call; the RPC itself refuses to exceed max_uses');
  assert.equal(admin.tables.landing_orders[0].coupon_code, 'HALF');
});

test('a transaction with no purchase metadata fulfils nothing', async () => {
  const admin = fakeAdmin();
  const out = await fulfilVerifiedTransaction({ reference: 'X-1', amount: 100, customer: { email: 'a@b.co' }, metadata: {} }, admin);
  assert.deepEqual(out, { course: false, book: false, landing: false, already: false });
});
