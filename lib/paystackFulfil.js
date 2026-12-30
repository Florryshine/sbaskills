import { createAdminClient } from './supabase-admin.js';
import { getProduct } from './landingProducts.js';

// Server-side fulfilment for a Paystack transaction that has ALREADY been
// verified as successful. Every step is idempotent, so the same transaction can
// safely arrive twice (browser callback + webhook, or a redelivered webhook).
//
// Which purchase it is comes from the transaction metadata that each checkout
// sets:  course_id (courses), book_id (library), product_slug (playbooks).
// School fees use their own webhook (/api/webhooks/paystack-school).

function metaValue(tx, key) {
  const m = tx?.metadata || {};
  if (m[key] !== undefined && m[key] !== null && m[key] !== '') return m[key];
  const custom = Array.isArray(m.custom_fields) ? m.custom_fields.find((f) => f?.variable_name === key) : null;
  return custom ? custom.value : undefined;
}

export async function recordLandingOrder(tx, admin = createAdminClient(), { applyCouponUsage: applyCoupon = null } = {}) {
  const productSlugRaw = String(metaValue(tx, 'product_slug') || metaValue(tx, 'product') || '');
  const reference = String(tx.reference || '');
  const productSlug = getProduct(productSlugRaw.toLowerCase().trim())
    ? productSlugRaw.toLowerCase().trim()
    : (/^jamb-/i.test(reference) ? 'jamb-playbook' : 'ai-playbook');
  const product = getProduct(productSlug);
  const email = String(tx.customer?.email || '').toLowerCase().slice(0, 254);
  const couponCode = typeof metaValue(tx, 'coupon_code') === 'string' && metaValue(tx, 'coupon_code') ? String(metaValue(tx, 'coupon_code')) : null;

  if (!email || !reference) return null;
  const { error } = await admin.from('landing_orders').upsert({
    reference,
    product_slug: productSlug,
    product_name: product?.name || String(metaValue(tx, 'product_name') || productSlug),
    amount_naira: Math.round(Number(tx.amount || 0) / 100),
    base_price_naira: product?.price ?? null,
    coupon_code: couponCode,
    email,
    customer_name: typeof metaValue(tx, 'customer_name') === 'string' ? String(metaValue(tx, 'customer_name')).slice(0, 120) : null,
    status: 'paid',
    paid_at: tx.paid_at || tx.created_at ? new Date(tx.paid_at || tx.created_at).toISOString() : new Date().toISOString(),
  }, { onConflict: 'reference', ignoreDuplicates: true });
  if (error && error.code !== '23505') console.error('[fulfil] landing_orders upsert failed:', error.message);
  if (couponCode) {
    // Loaded lazily so this module stays loadable in plain Node tests.
    const apply = applyCoupon || (await import('./landingCoupons.js')).applyCouponUsage;
    await apply(couponCode);
  }
  return { productSlug, couponCode };
}

export async function fulfilVerifiedTransaction(tx, admin = createAdminClient()) {
  const reference = String(tx.reference || '');
  const amountNaira = Math.round(Number(tx.amount || 0) / 100);
  const out = { course: false, book: false, landing: false, already: false };

  const courseId = metaValue(tx, 'course_id');
  const studentId = metaValue(tx, 'student_id');
  if (courseId && studentId) {
    const { data: course } = await admin.from('courses').select('id, price').eq('id', String(courseId)).maybeSingle();
    if (course && amountNaira >= Math.round(Number(course.price || 0))) {
      const { data: existing } = await admin.from('enrollments').select('id').eq('payment_reference', reference).maybeSingle();
      const { data: active } = existing ? [existing] : await admin.from('enrollments').select('id').eq('student_id', String(studentId)).eq('course_id', String(courseId)).eq('status', 'active').maybeSingle();
      if (existing || active) {
        out.already = true;
      } else {
        const { error } = await admin.from('enrollments').insert({
          student_id: String(studentId), course_id: String(courseId), payment_reference: reference,
          amount_paid: amountNaira, status: 'active', payment_type: 'paystack',
        });
        if (error) console.error('[fulfil] enrollment insert failed:', error.message); else out.course = true;
      }
    }
  }

  const bookId = metaValue(tx, 'book_id');
  if (bookId && studentId) {
    const { data: book } = await admin.from('books').select('id, price').eq('id', String(bookId)).maybeSingle();
    if (book && amountNaira >= Math.round(Number(book.price || 0))) {
      const { data: existing } = await admin.from('book_purchases').select('id').eq('payment_reference', reference).maybeSingle();
      const { data: active } = existing ? [existing] : await admin.from('book_purchases').select('id').eq('student_id', String(studentId)).eq('book_id', String(bookId)).eq('status', 'active').maybeSingle();
      if (existing || active) {
        out.already = true;
      } else {
        const { error } = await admin.from('book_purchases').insert({
          student_id: String(studentId), book_id: String(bookId), payment_reference: reference,
          amount_paid: amountNaira, status: 'active', payment_type: 'paystack',
        });
        if (error) console.error('[fulfil] book purchase insert failed:', error.message); else out.book = true;
      }
    }
  }

  const productSlug = metaValue(tx, 'product_slug') || metaValue(tx, 'product');
  if (productSlug || /^jamb-/i.test(reference)) {
    const recorded = await recordLandingOrder(tx);
    if (recorded) out.landing = true;
  }
  return out;
}
