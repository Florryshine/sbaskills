// app/api/admin/character-animation/parse/route.js
// Script -> project JSON for the visual editor's "Parse script" button.
// Pure deterministic parsing (lib/character-engine/parse.js): no LLM call,
// no API cost, instant feedback on unparsed lines.

import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { parseScript } from '../../../../../lib/character-engine/parse';
import { sampleProject } from '../../../../../lib/character-engine/schema';

export const maxDuration = 30;

export async function POST(req) {
  const { response } = await requireAdminApi();
  if (response) return response;
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (body.sample) {
    return NextResponse.json({ project: sampleProject(), unparsed: [], validationErrors: [] });
  }
  const script = String(body.script || '');
  if (!script.trim()) return NextResponse.json({ error: 'Provide a script.' }, { status: 400 });
  try {
    const { project, unparsed, validationErrors } = parseScript(script, {
      title: body.title,
      environment: body.environment,
    });
    return NextResponse.json({ project, unparsed, validationErrors });
  } catch (err) {
    return NextResponse.json({ error: `Parse failed: ${err.message}` }, { status: 400 });
  }
}
