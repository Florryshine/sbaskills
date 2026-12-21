import { NextResponse } from 'next/server';
import { generateWithFallback } from '@/lib/llmFallbackChain';
import { parseJsonFromText } from '@/lib/robustJsonParse';
import { requireAdminApi } from '@/lib/require-admin-api';
import { validateAffirmationScript } from '@/lib/affirmationScriptValidation.mjs';

export const maxDuration = 45;

export async function POST(request) {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;

  try {
    const body = await request.json();
    const topic = String(body.topic || '').trim().slice(0, 300);
    const count = Math.max(5, Math.min(12, Math.floor(Number(body.count) || 8)));
    if (!topic) {
      return NextResponse.json({ error: 'Enter a theme for the affirmations.' }, { status: 400 });
    }

    const prompt = `You are the original motivational scriptwriter for Shiney Brain Academy.
Write a BRAND-NEW affirmation script for this exact topic. Do not reuse stock affirmations, previous scripts, sample wording, or generic motivational templates.

EXACT TOPIC: "${topic}"
AUDIENCE: Nigerian secondary-school and JAMB students.
OUTPUT COUNT: exactly ${count} affirmations.

CONTENT REQUIREMENTS:
- Interpret the topic carefully and make every affirmation clearly relevant to it.
- Write in the student's first-person voice, as words the student can say aloud ("I...").
- Make each line a distinct thought with a different angle, action, feeling, or belief. No paraphrased duplicates.
- Be emotionally grounded, specific, believable and encouraging. Use natural, clear English.
- Prefer concrete, topic-specific language over generic lines such as "I will not fail", "I am prepared for success", or "I am capable of scoring 300+" unless the exact topic genuinely calls for that idea.
- Do not promise guaranteed outcomes, use shame or fear, or suggest success happens without effort.
- Keep each affirmation concise (about 6–16 words) and suitable for one video screen.
- Write a fresh opening line under 12 words that invites the student to breathe and repeat.
- Do not include headings, numbering, commentary, markdown or text outside the JSON.

Return exactly this JSON shape:
{"intro":"fresh short opening line","affirmations":["I ...","I ..."]}

Before responding, check that there are exactly ${count} non-empty, distinct affirmations and that every line fits the exact topic.`;

    const { result, usedProvider, errors } = await generateWithFallback(
      prompt,
      (output) => parseJsonFromText(output, 'object'),
      (parsed) => validateAffirmationScript(parsed, count),
      1800,
      {
        // Keep this interactive route inside Vercel's 45-second function
        // window. A slow Gemini key/model must not block every fallback.
        attemptTimeoutMs: 7500,
        totalTimeoutMs: 34000,
        repairInvalidResponse: false,
      }
    );

    if (!result) {
      const detail = errors?.length ? ` Provider details: ${errors.join(' | ')}` : '';
      throw new Error(
        `AI providers could not produce a complete, original script for "${topic}". Please retry.${detail}`
      );
    }

    return NextResponse.json({
      script: {
        intro: result.intro.trim().slice(0, 120),
        affirmations: result.affirmations.map((item) => item.trim()),
      },
      provider: usedProvider,
      topic,
    });
  } catch (error) {
    console.error('Affirmation script generation failed:', error);
    return NextResponse.json(
      { error: error.message || 'Could not generate affirmation script.' },
      { status: 500 }
    );
  }
}
