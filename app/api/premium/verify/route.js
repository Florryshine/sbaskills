import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';
import { verifyAndFulfilPremiumPayment } from '@/lib/premium/payments';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const supabase = createRouteHandlerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Sign in to confirm your Premium payment.' }, { status: 401 });
  const reference = new URL(request.url).searchParams.get('reference');
  try {
    const result = await verifyAndFulfilPremiumPayment(reference, user.id);
    return NextResponse.json(result, { status: result.success ? 200 : 400, headers: { 'Cache-Control': 'no-store' } });
  } catch (verificationError) {
    console.error('[premium-verify]', verificationError);
    return NextResponse.json({ error: 'We could not confirm the payment yet. Your payment has not been discarded; refresh this page shortly.' }, { status: 503 });
  }
}
