import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { verifyAndFulfilPremiumPayment } from '@/lib/premium/payments';

export const dynamic = 'force-dynamic';

function validSignature(rawBody, signature) {
  if (!process.env.PAYSTACK_SECRET_KEY || !signature) return false;
  const expected = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(rawBody).digest('hex');
  const received = Buffer.from(String(signature), 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  return received.length === expectedBuffer.length && crypto.timingSafeEqual(received, expectedBuffer);
}

export async function POST(request) {
  const rawBody = await request.text();
  if (!validSignature(rawBody, request.headers.get('x-paystack-signature'))) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }
  let event;
  try { event = JSON.parse(rawBody); } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const reference = event?.data?.reference;
  if (event?.event !== 'charge.success' || typeof reference !== 'string' || !reference.startsWith('SBAPREMIUM-')) {
    return NextResponse.json({ received: true, ignored: true });
  }
  try {
    const result = await verifyAndFulfilPremiumPayment(reference);
    if (!result.success) return NextResponse.json({ received: true, ignored: true, reason: result.error });
    return NextResponse.json({ received: true, idempotent: Boolean(result.idempotent) });
  } catch (error) {
    console.error('[premium-paystack-webhook]', error);
    return NextResponse.json({ error: 'Could not process Premium payment.' }, { status: 500 });
  }
}
