import { NextResponse } from 'next/server';
import { recordLandingOrder } from '@/lib/paystackFulfil';

// Private community invite. Prefer the TELEGRAM_INVITE_URL env var so the link
// can be rotated without a deploy; it is never shipped in the client bundle.
const INVITE_URL = process.env.TELEGRAM_INVITE_URL || 'https://t.me/+rtQ4PBtFxCtkYWNk';

// GET /api/landing/verify?reference=xxx
// Confirms a Paystack transaction actually succeeded before the thank-you page
// hands over the community invite. Never trust the mere presence of a callback
// hit as proof of payment — always verify server-side against Paystack.
//
// On success it also (idempotently):
//   • records the sale in landing_orders (reference is unique, so a refresh or
//     a re-visit never double-counts), and
//   • increments coupon usage when the payment carried a coupon code.
export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const reference = searchParams.get('reference') || searchParams.get('trxref');

  if (!reference || !/^[A-Za-z0-9_-]{3,200}$/.test(reference)) {
    return NextResponse.json({ success: false, error: 'Missing or invalid reference.' }, { status: 400 });
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    return NextResponse.json({ success: false, error: 'Payment verification is not configured.' }, { status: 503 });
  }

  try {
    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` }, cache: 'no-store' }
    );
    const data = await res.json();
    const tx = data?.data;
    const success = !!data.status && tx?.status === 'success';
    if (!success) {
      return NextResponse.json({ success: false, error: 'Payment was not completed.' });
    }

    const recorded = await recordLandingOrder(tx);
    const productSlug = recorded?.productSlug || 'ai-playbook';
    const amountNaira = Math.round(Number(tx.amount || 0) / 100);
    const email = String(tx.customer?.email || '').toLowerCase();
    return NextResponse.json({
      success: true,
      reference,
      product: productSlug,
      amount: amountNaira,
      email: email || null,
      inviteUrl: INVITE_URL,
    });
  } catch (error) {
    console.error('Landing verify error:', error);
    return NextResponse.json({ success: false, error: 'Could not verify payment right now.' }, { status: 500 });
  }
}
