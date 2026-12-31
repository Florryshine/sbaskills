import { createAdminClient } from '@/lib/supabase-admin';

export async function verifyAndFulfilPremiumPayment(reference, expectedUserId = null) {
  if (!reference || !/^SBAPREMIUM-[A-Za-z0-9_-]{8,100}$/.test(reference)) {
    return { success: false, error: 'Invalid payment reference.' };
  }
  if (!process.env.PAYSTACK_SECRET_KEY) throw new Error('Paystack is not configured.');

  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  const transaction = payload?.data;
  if (!response.ok || !payload.status || transaction?.status !== 'success') {
    return { success: false, error: 'Paystack has not confirmed this payment.' };
  }

  const metadata = transaction.metadata || {};
  const userId = metadata.sba_user_id;
  const planSlug = metadata.sba_plan_slug;
  if (!userId || !planSlug || (expectedUserId && userId !== expectedUserId)) {
    return { success: false, error: 'This payment does not match your SBA account.' };
  }
  if (transaction.currency !== 'NGN' || !Number.isInteger(Number(transaction.amount))) {
    return { success: false, error: 'The payment currency or amount is invalid.' };
  }

  const admin = createAdminClient();
  const { data: intent, error: intentError } = await admin.from('premium_payment_intents')
    .select('user_id, plan_slug, amount_kobo, duration_days, status')
    .eq('paystack_reference', reference).maybeSingle();
  if (intentError) throw intentError;
  if (!intent || intent.user_id !== userId || intent.plan_slug !== planSlug) {
    return { success: false, error: 'This payment does not match an SBA checkout attempt.' };
  }
  if (Number(transaction.amount) !== Number(intent.amount_kobo)) {
    return { success: false, error: 'The amount paid does not match the original checkout.' };
  }

  const { data, error } = await admin.rpc('premium_fulfil_payment', {
    p_reference: reference,
    p_user_id: userId,
    p_plan_slug: planSlug,
    p_amount_kobo: Number(transaction.amount),
    p_paid_at: transaction.paid_at || transaction.paidAt || new Date().toISOString(),
  });
  if (error) throw error;
  return { success: true, ...data };
}
