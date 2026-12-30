import { NextResponse } from 'next/server';
import { landingSupabaseAdmin } from '@/lib/landingSupabaseAdmin';

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  const { email, source = 'section', productSlug = 'ai-playbook' } = body;

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  // Same shape Supabase Auth accepts; keeps junk and oversized values out of landing_leads.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 254) {
    return NextResponse.json({ error: 'A valid email is required.' }, { status: 400 });
  }
  const cleanSource = String(source).slice(0, 40);
  const cleanSlug = String(productSlug).slice(0, 80);

  const supabase = landingSupabaseAdmin();
  const { error } = await supabase
    .from('landing_leads')
    .insert({ email: cleanEmail, source: cleanSource, product_slug: cleanSlug });

  if (error && error.code !== '23505') {
    console.error('Lead insert failed:', error);
    return NextResponse.json({ error: 'Could not save lead.' }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
