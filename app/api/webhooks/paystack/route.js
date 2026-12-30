import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { fulfilVerifiedTransaction } from '@/lib/paystackFulfil';

export const dynamic = 'force-dynamic';

// Paystack → SBA webhook for courses, library books and playbook orders.
// Before this, a purchase was only recorded if the buyer's browser made it
// back to the site; closing the tab after paying meant paid-but-not-enrolled.
//
// Setup (Paystack dashboard → Settings → API Keys & Webhooks): add
//   https://shineybrainacademy.com.ng/api/webhooks/paystack
// and send the "charge.success" event. School fees keep their own webhook.

function signatureMatches(rawBody, signature) {
  if (!process.env.PAYSTACK_SECRET_KEY || !signature) return false;
  const expected = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(rawBody).digest('hex');
  const received = Buffer.from(String(signature), 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  return received.length === expectedBuffer.length && crypto.timingSafeEqual(received, expectedBuffer);
}

async function verifyWithPaystack(reference) {
  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.status && data.data?.status === 'success' ? data.data : null;
}

export async function POST(request) {
  const rawBody = await request.text();
  if (!signatureMatches(rawBody, request.headers.get('x-paystack-signature'))) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const reference = event?.data?.reference;
  if (event?.event !== 'charge.success' || typeof reference !== 'string' || reference.startsWith('SBAFEE-')) {
    return NextResponse.json({ received: true, ignored: true });
  }

  // Never trust the event body alone: confirm the transaction with Paystack.
  const tx = await verifyWithPaystack(reference);
  if (!tx) return NextResponse.json({ received: true, ignored: true, reason: 'not verified as successful' });

  try {
    const result = await fulfilVerifiedTransaction(tx);
    return NextResponse.json({ received: true, reference, ...result });
  } catch (error) {
    console.error('[paystack-webhook] fulfilment failed:', error);
    // 500 so Paystack retries the delivery.
    return NextResponse.json({ error: 'Fulfilment failed; will retry.' }, { status: 500 });
  }
}
