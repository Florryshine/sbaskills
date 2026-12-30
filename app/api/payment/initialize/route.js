import { NextResponse } from 'next/server';
import { checkCoupon } from '@/lib/landingCoupons';
import { getProduct } from '@/lib/landingProducts';

// POST { product, coupon?, email, name? }
// The amount charged is ALWAYS derived from the server-side product catalogue
// (lib/landingProducts.js) and the coupon table. Any `basePrice` sent by the
// client is ignored — previously it was charged as-is, so a tampered request
// could pay ₦1 for a ₦5,000 product.
export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const { coupon, product, email, name } = body || {};
    const productSlug = typeof product === 'string' && getProduct(product) ? product : 'jamb-playbook';
    const productInfo = getProduct(productSlug);

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 254) {
      return NextResponse.json({ error: 'A valid email is required.' }, { status: 400 });
    }

    const check = await checkCoupon(coupon, productSlug);
    if (!check.valid) {
      return NextResponse.json({ error: 'That coupon code is not valid or has expired.' }, { status: 400 });
    }
    const amount = Math.max(0, Math.round(check.finalPrice));
    if (!(amount > 0)) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    // Generate unique reference
    const reference = 'JAMB-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);

    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://shineybrainacademy.com.ng';

    // Initialize Paystack transaction
    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        amount: amount * 100, // Paystack uses kobo
        reference: reference,
        callback_url: `${baseUrl}/jamb-playbook/thank-you`,
        metadata: {
          product_slug: productSlug,
          product_name: productInfo.name,
          base_price: productInfo.price,
          coupon_code: check.coupon ? check.coupon.code : null,
          customer_name: typeof name === 'string' ? name.slice(0, 120) : null,
          custom_fields: [
            { display_name: 'Product', variable_name: 'product', value: productSlug },
            { display_name: 'Coupon', variable_name: 'coupon', value: check.coupon ? check.coupon.code : 'none' },
          ],
        },
      }),
    });

    const data = await response.json();

    if (data.status) {
      return NextResponse.json({
        authorization_url: data.data.authorization_url,
        reference: data.data.reference,
        amount,
      });
    } else {
      return NextResponse.json(
        { error: data.message || 'Payment initialization failed' },
        { status: 400 }
      );
    }
  } catch (error) {
    console.error('Payment initialization error:', error);
    return NextResponse.json(
      { error: 'Payment initialization failed' },
      { status: 500 }
    );
  }
}
