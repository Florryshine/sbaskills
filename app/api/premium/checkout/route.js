import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { randomUUID } from 'node:crypto';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const supabase = createRouteHandlerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Sign in to join the Premium Class.' }, { status: 401 });

    const { data: profile, error: profileError } = await supabase.from('profiles').select('id, email').eq('id', user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return NextResponse.json({ error: 'Your SBA student profile is not ready. Please complete registration first.' }, { status: 403 });
    const payerEmail = user.email || profile.email;
    if (!payerEmail) return NextResponse.json({ error: 'Add an email address to your SBA account before making payment.' }, { status: 400 });

    const body = await request.json().catch(() => ({}));
    const planSlug = String(body.planSlug || 'monthly').trim();
    const admin = createAdminClient();
    const { data: plan, error: planError } = await admin.from('premium_plans')
      .select('slug, name, amount_kobo, duration_days').eq('slug', planSlug).eq('active', true).maybeSingle();
    if (planError) throw planError;
    if (!plan) return NextResponse.json({ error: 'That Premium plan is not available.' }, { status: 400 });
    if (!process.env.PAYSTACK_SECRET_KEY) throw new Error('Paystack is not configured.');

    const reference = `SBAPREMIUM-${randomUUID()}`;
    const { error: intentError } = await admin.from('premium_payment_intents').insert({
      paystack_reference: reference,
      user_id: user.id,
      plan_slug: plan.slug,
      amount_kobo: Number(plan.amount_kobo),
      duration_days: Number(plan.duration_days),
      status: 'pending',
    });
    if (intentError) throw intentError;
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://shineybrainacademy.com.ng';
    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: payerEmail,
        amount: Number(plan.amount_kobo),
        currency: 'NGN',
        reference,
        callback_url: `${baseUrl}/premium/confirmation`,
        metadata: {
          sba_product: 'premium-class',
          sba_user_id: user.id,
          sba_plan_slug: plan.slug,
          custom_fields: [
            { display_name: 'SBA Account', variable_name: 'sba_user_id', value: user.id },
            { display_name: 'Premium Plan', variable_name: 'sba_plan_slug', value: plan.slug },
          ],
        },
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.status || !result.data?.authorization_url) {
      await admin.from('premium_payment_intents').update({ status: 'failed', updated_at: new Date().toISOString() }).eq('paystack_reference', reference);
      return NextResponse.json({ error: result.message || 'Could not start Paystack checkout.' }, { status: 502 });
    }
    return NextResponse.json({ authorization_url: result.data.authorization_url, reference });
  } catch (error) {
    console.error('[premium-checkout]', error);
    return NextResponse.json({ error: 'Unable to start checkout. Please try again.' }, { status: 500 });
  }
}
