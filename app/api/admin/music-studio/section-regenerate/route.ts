import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { generateJsonText } from '@/lib/studio/geminiClient';
import type { SongSpec } from '@/lib/studio/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function extractLines(raw: string): Array<{ text: string }> | null {
  const cleaned = raw.replace(/```json|```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(parsed.lines)) return null;
    return parsed.lines
      .filter((line: unknown): line is { text: string } => isRecord(line) && typeof line.text === 'string')
      .map((line) => ({ text: line.text.trim().slice(0, 180) }));
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!isRecord(parsed)) throw new Error('Expected an object');
    body = parsed;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const spec = body.spec as SongSpec | undefined;
  const sectionId = typeof body.sectionId === 'string' ? body.sectionId : '';
  const instruction = typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 800) : '';
  if (!spec || typeof spec.topic !== 'string' || !Array.isArray(spec.sections) || !sectionId) {
    return NextResponse.json({ error: 'A valid song and section are required.' }, { status: 400 });
  }
  if (spec.sections.length > 20 || JSON.stringify(spec).length > 30000) {
    return NextResponse.json({ error: 'The song specification is too large to regenerate safely.' }, { status: 413 });
  }
  const section = spec.sections.find((item) => item.id === sectionId);
  if (!section || !Array.isArray(section.lines) || section.lines.length < 1 || section.lines.length > 12) {
    return NextResponse.json({ error: 'This section cannot be regenerated.' }, { status: 404 });
  }

  const sourceLines = section.lines.map((line, index) => ({
    line: index + 1,
    current_lyric: line.text,
    verified_fact_to_preserve: line.fact || null,
  }));
  const prompt = [
    'Rewrite only the selected song section for Shiney Brain Academy.',
    'Return JSON only: {"lines":[{"text":"..."}]}.',
    'Return exactly the same number of lines as the input.',
    'Preserve every supplied verified_fact_to_preserve accurately. Never add, remove, or alter educational facts.',
    'Keep lyrics singable, natural, memorable, age-appropriate, and easy to pronounce.',
    'Do not write section labels, line numbers, explanations, or markdown.',
    'Song topic: ' + spec.topic,
    'Song genre: ' + spec.genre + '; mood: ' + spec.mood + '; tempo: ' + spec.tempoBpm + ' BPM.',
    'Section: ' + section.name,
    'Current lines and facts: ' + JSON.stringify(sourceLines),
    instruction ? 'Creative direction: ' + instruction : 'Create a fresh lyric concept and rhyme pattern.',
  ].join('\n');

  const generated = await generateJsonText(
    'You are a careful educational songwriter. Factual accuracy outranks rhyme. Output valid JSON only.',
    prompt,
  );
  if (!generated.text) {
    return NextResponse.json({ error: generated.userMessage || 'The lyric provider is unavailable. No changes were made.' }, { status: 503 });
  }

  const lines = extractLines(generated.text);
  if (!lines || lines.length !== section.lines.length || lines.some((line) => line.text.length < 3)) {
    return NextResponse.json({ error: 'The AI returned an invalid section. Your original lyrics were kept unchanged; try again.' }, { status: 502 });
  }

  const next: SongSpec = JSON.parse(JSON.stringify(spec));
  const target = next.sections.find((item) => item.id === sectionId)!;
  target.lines = target.lines.map((line, index) => ({
    ...line,
    text: lines[index].text,
    words: lines[index].text.split(/\s+/).filter(Boolean).map((word) => ({ text: word, notes: [] })),
  }));
  return NextResponse.json({ success: true, spec: next, provider: generated.model || 'configured AI' });
}
