import { NextResponse } from 'next/server';
import { synthesizeLine, getAudioMimeType } from '@/lib/podcastTTS';
import { requireAdminApi } from '@/lib/require-admin-api';

export const maxDuration = 45;

export async function POST(request) {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;
  try {
    const body = await request.json();
    const segments = Array.isArray(body.segments) ? body.segments.map(x => String(x || '').trim()).filter(Boolean).slice(0, 31) : [];
    const text = String(body.text || '').trim().slice(0, 5000);
    if (!segments.length && !text) return NextResponse.json({ error: 'Narration text is required.' }, { status: 400 });
    const speaker = body.voice === 'host_b' ? 'host_b' : 'host_a';
    const emotion = ['neutral', 'serious', 'calm'].includes(body.emotion) ? body.emotion : 'calm';
    const speed = Math.max(0.6, Math.min(1, Number(body.speed) || 0.8));
    if (segments.length) {
      const audioSegments = [];
      for (const segment of segments) {
        const audio = await synthesizeLine(segment.slice(0, 1200), speaker, emotion, speed);
        audioSegments.push({ audioBase64: audio.toString('base64'), mimeType: getAudioMimeType(audio), text: segment });
      }
      return NextResponse.json({ audioSegments });
    }
    const audio = await synthesizeLine(text, speaker, emotion, speed);
    return NextResponse.json({ audioBase64: audio.toString('base64'), mimeType: getAudioMimeType(audio) });
  } catch (error) {
    console.error('Affirmation narration failed:', error);
    return NextResponse.json({ error: error.message || 'Narration generation failed.' }, { status: 502 });
  }
}
