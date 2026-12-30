import { NextResponse } from 'next/server';
import { checkCoupon } from '@/lib/landingCoupons';
import { getProduct } from '@/lib/landingProducts';

// GET /api/landing/coupons/validate?code=X&product=slug
// Uses the same server-side coupon rules as /api/landing/checkout and
// /api/payment/initialize (active, not expired, under max_uses). The final
// price is computed from the server-side catalogue; a client-sent basePrice
// is ignored.
export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code')?.trim().toUpperCase();
  const productSlug = searchParams.get('product') || 'jamb-playbook';

  if (!code) {
    return NextResponse.json({ valid: false, error: 'Coupon code required' }, { status: 400 });
  }
  const product = getProduct(productSlug);
  if (!product) {
    return NextResponse.json({ valid: false, error: 'Unknown product' }, { status: 400 });
  }

  try {
    const check = await checkCoupon(code, productSlug);
    if (!check.valid) {
      const reason = check.reason === 'exhausted'
        ? 'This coupon has reached its maximum uses'
        : check.reason === 'expired'
          ? 'This coupon code has expired'
          : 'Invalid or inactive coupon code';
      return NextResponse.json({ valid: false, error: reason });
    }

    const finalPrice = Math.max(0, Math.round(check.finalPrice));
    return NextResponse.json({
      valid: true,
      code: check.coupon.code,
      discountType: check.coupon.discount_type,
      discountValue: check.coupon.discount_value,
      discountAmount: Math.max(0, product.price - finalPrice),
      finalPrice,
      basePrice: product.price,
      maxUses: check.coupon.max_uses,
      usedCount: check.coupon.used_count,
    });
  } catch (error) {
    console.error('Coupon validation error:', error);
    return NextResponse.json({ valid: false, error: 'Failed to validate coupon' }, { status: 500 });
  }
}
