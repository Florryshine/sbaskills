import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';

export const maxDuration = 60;

function configuredBatchEndpoint() {
  const value = process.env.SBA_TTS_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && process.env.NODE_ENV === 'production') return null;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function pcm16ToWavBase64(pcm: Buffer, sampleRate = 24000): string {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}

async function synthesizeWithEdge(item: string): Promise<string> {
  const endpoint = (process.env.TTS_ENDPOINT || 'https://openai-edge-tts-aqq1.onrender.com').replace(/\/+$/, '');
  const controller = new AbortController();
  // 12s: a dead endpoint must not eat a fifth of the whole request budget
  // for every single syllable (20s × 80 syllables was why batches died).
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`${endpoint}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'tts-1',
        input: item,
        voice: 'en-NG-EzinneNeural',
        speed: 1,
        response_format: 'wav',
      }),
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`SBA Edge TTS returned HTTP ${response.status}: ${detail.slice(0, 180)}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 512 || bytes.toString('ascii', 0, 4) !== 'RIFF') {
      throw new Error('SBA Edge TTS did not return a valid WAV audio file.');
    }
    return bytes.toString('base64');
  } finally {
    clearTimeout(timeout);
  }
}

// Documented Gemini TTS models (generateContent + responseModalities AUDIO).
// The previous implementation called a non-existent `v1beta/interactions`
// endpoint, so every Gemini fallback failed and songs lost their vocals.
const GEMINI_TTS_MODELS = [
  process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts',
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);

async function synthesizeWithGemini(item: string, apiKeys: string[], voiceName: string, narration = false): Promise<string> {
  let lastError = 'Gemini TTS returned no audio.';
  for (const model of GEMINI_TTS_MODELS) {
    for (const apiKey of apiKeys) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [{
                role: 'user',
                parts: [{
                  text: narration ? `Speak this educational narration clearly and naturally in a warm Nigerian English teaching voice. Use normal conversational pacing, clear pronunciation and brief natural pauses. Do not sing, do not add an introduction, and do not omit or paraphrase any words: ${item}` : `Pronounce only this English syllable clearly and naturally, sustained on one steady pitch, with no introduction or extra words: ${item}`,
                }],
              }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
              },
            }),
            signal: controller.signal,
            cache: 'no-store',
          },
        );

        const payload = await response.json().catch(() => null) as {
          error?: { message?: string };
          candidates?: Array<{
            content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
          }>;
        } | null;

        if (!response.ok) {
          lastError = payload?.error?.message || `Gemini TTS (${model}) returned HTTP ${response.status}`;
          // Try the next key/model on quota/permission problems, otherwise fail fast.
          if ([401, 403, 429].includes(response.status) || /quota|rate.?limit|exhausted/i.test(lastError)) continue;
          throw new Error(lastError);
        }

        const part = payload?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        const audioData = part?.inlineData?.data;
        if (!audioData) {
          lastError = `Gemini TTS (${model}) returned no audio data.`;
          continue;
        }

        const mime = part?.inlineData?.mimeType ?? '';
        const bytes = Buffer.from(audioData, 'base64');
        // The TTS models answer with raw 16-bit PCM (audio/L16;rate=24000);
        // wrap it in a WAV header unless the provider already sent one.
        if (bytes.length >= 44 && bytes.toString('ascii', 0, 4) === 'RIFF') {
          return bytes.toString('base64');
        }
        const rateMatch = /rate=(\d+)/i.exec(mime);
        return pcm16ToWavBase64(bytes, rateMatch ? Number(rateMatch[1]) : 24000);
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Gemini TTS failed.';
        if (!/429|quota|rate.?limit/i.test(lastError)) throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  }
  throw new Error(lastError);
}

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const endpoint = configuredBatchEndpoint();
  const edgeAvailable = Boolean(process.env.TTS_ENDPOINT || 'https://openai-edge-tts-aqq1.onrender.com');
  const geminiAvailable = Boolean(process.env.GEMINI_API_KEY_1 || process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY_3 || process.env.GEMINI_API_KEY);
  return NextResponse.json({
    available: Boolean(endpoint || edgeAvailable || geminiAvailable),
    provider: endpoint ? 'sba-voice-engine' : edgeAvailable ? 'edge-tts' : geminiAvailable ? 'gemini-tts' : 'unavailable',
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let body: { items?: unknown; voice?: unknown; speed?: unknown; mode?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!Array.isArray(body.items)) {
    return NextResponse.json({ error: 'items must be an array of text fragments' }, { status: 400 });
  }
  const narration = body.mode === 'narration';
  const items = Array.from(new Set(
    body.items
      .filter((item): item is string => typeof item === 'string')
      .map((item) => {
        const clean = item.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
        return narration ? clean.slice(0, 420) : clean.slice(0, 80).toLowerCase();
      })
      .filter(Boolean)
  )).slice(0, narration ? 36 : 48);
  if (!items.length) return NextResponse.json({ error: narration ? 'No valid narration lines supplied' : 'No valid syllables supplied' }, { status: 400 });

  const endpoint = configuredBatchEndpoint();
  if (endpoint) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 50000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, voice: body.voice, speed: body.speed, mode: narration ? 'narration' : 'singing' }),
        signal: controller.signal,
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        return NextResponse.json({ error: 'The SBA voice engine request failed', available: false }, { status: 502 });
      }
      if (!payload || typeof payload.audio !== 'object' || Array.isArray(payload.audio)) {
        return NextResponse.json({ error: 'The SBA voice engine returned an invalid audio response' }, { status: 502 });
      }
      const normalizedAudio = Object.fromEntries(
        Object.entries(payload.audio as Record<string, string>).map(([key, value]) => [key.toLowerCase(), value])
      );
      return NextResponse.json({ audio: normalizedAudio, available: true, provider: 'sba-voice-engine' });
    } catch {
      return NextResponse.json({ error: 'The SBA voice engine could not be reached', available: false }, { status: 502 });
    } finally {
      clearTimeout(timeout);
    }
  }

  const apiKeys = Array.from(new Set([
    process.env.GEMINI_API_KEY_1,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY,
  ].filter((value): value is string => Boolean(value && value.trim()))));
  const edgeEndpoint = process.env.TTS_ENDPOINT || 'https://openai-edge-tts-aqq1.onrender.com';
  if (!apiKeys.length && !edgeEndpoint) {
    return NextResponse.json({
      available: false,
      error: 'No voice engine is configured. Add TTS_ENDPOINT, GEMINI_API_KEY_1, or GEMINI_API_KEY_2.',
    }, { status: 503 });
  }

  const requestedVoice = typeof body.voice === 'string' ? body.voice : 'Kore';
  const allowedVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Leda', 'Aoede', 'Zephyr', 'Orus'];
  const voiceName = allowedVoices.includes(requestedVoice) ? requestedVoice : 'Kore';
  const audio: Record<string, string> = {};
  const errors: string[] = [];
  let edgeCount = 0;
  let geminiCount = 0;
  let next = 0;
  // Circuit breaker: the shared Edge endpoint is a free public service that is
  // frequently asleep or unreachable from datacenter IPs. After two failures
  // in a row, stop trying it for the remaining syllables so the batch can
  // finish inside the function timeout instead of stalling 12s per item.
  let edgeBroken = false;
  let edgeConsecutiveFailures = 0;

  // Prefer the existing Nigerian Edge TTS service (no additional Gemini
  // calls); fall back to Gemini Flash TTS if the Edge service is down.
  const workers = Array.from({ length: Math.min(6, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      if (!edgeBroken) {
        try {
          audio[item.toLowerCase()] = await synthesizeWithEdge(item);
          edgeCount++;
          edgeConsecutiveFailures = 0;
          continue;
        } catch (edgeError) {
          edgeConsecutiveFailures++;
          if (edgeConsecutiveFailures >= 2) edgeBroken = true;
          if (!apiKeys.length) {
            errors.push(edgeError instanceof Error ? edgeError.message : 'SBA Edge TTS failed.');
            continue;
          }
        }
      }
      if (!apiKeys.length) continue;
      try {
        audio[item.toLowerCase()] = await synthesizeWithGemini(item, apiKeys, voiceName, narration);
        geminiCount++;
      } catch (geminiError) {
        errors.push(geminiError instanceof Error ? geminiError.message : 'Gemini TTS failed.');
      }
    }
  });

  await Promise.all(workers);
  if (Object.keys(audio).length === 0) {
    return NextResponse.json({
      available: false,
      error: errors[0] || 'No configured voice engine returned usable audio.',
    }, { status: 502 });
  }

  return NextResponse.json({
    audio,
    available: true,
    provider: edgeCount && geminiCount ? 'edge-tts+gemini-tts' : edgeCount ? 'edge-tts' : 'gemini-tts',
    missing: errors.length,
  });
}
