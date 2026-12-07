import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createRouteHandlerClient } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const maxDuration = 30;

const KEYS = [
  process.env.GEMINI_API_KEY_1,
  process.env.GEMINI_API_KEY_2,
  process.env.GEMINI_API_KEY_3,
  process.env.GEMINI_API_KEY,
].filter(Boolean);

const MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash'];

export async function POST(request) {
  try {
    const session = createRouteHandlerClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Sign in as an admin to generate a story.' }, { status: 401 });
    const { data: profile } = await session.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (profile?.role !== 'admin') return NextResponse.json({ error: 'Admin access is required.' }, { status: 403 });

    const body = await request.json();
    const topic = String(body.topic || '').trim().slice(0, 500);
    if (topic.length < 3) return NextResponse.json({ error: 'Enter a story idea or topic (at least 3 characters).' }, { status: 400 });

    const audience = String(body.audience || 'children aged 8–12').slice(0, 80);
    const moral = String(body.moral || '').trim().slice(0, 300);
    const duration = Math.max(30, Math.min(600, Number(body.durationSeconds) || 90));
    const tone = String(body.tone || 'funny, engaging and memorable').slice(0, 100);
    const language = String(body.language || 'English').slice(0, 60);
    if (!KEYS.length) return NextResponse.json({ error: 'Gemini is not configured on the server. Add GEMINI_API_KEY_1 or GEMINI_API_KEY in Vercel.' }, { status: 503 });

    const prompt = `Write an original short animated moral-story script for Shiney Brain Academy.
Story idea/topic: ${topic}
Target audience: ${audience}
Desired spoken duration: about ${duration} seconds.
Tone: ${tone}
Language: ${language}
${moral ? `Required moral/lesson: ${moral}` : 'Invent a clear, age-appropriate moral that genuinely follows from the events.'}

Requirements:
- Make it entertaining, coherent, vivid and suitable for narration.
- Give the story a beginning, problem, escalation, consequence and satisfying ending.
- Do not force every story into a farmer/animal/school template. Choose characters and setting that fit this particular idea.
- Use dialogue sparingly and make actions visually depictable for a future 3D animation engine.
- Finish with a short, explicit moral lesson.
- Estimate the spoken duration realistically; do not pad with repetition.
- Return ONLY valid JSON with this exact shape:
{"title":"...","script":"Complete narration, with dialogue where useful, and the moral included naturally at the end.","moral":"...","characters":[{"name":"...","description":"Visual description for selecting a reusable 3D model"}],"environments":["..."],"props":["..."]}
No markdown fences or commentary.`;

    let lastError = 'Gemini could not generate the story.';
    for (const key of KEYS) {
      const client = new GoogleGenerativeAI(key);
      for (const modelName of MODELS) {
        try {
          const model = client.getGenerativeModel({
            model: modelName,
            generationConfig: { responseMimeType: 'application/json', temperature: 0.9, maxOutputTokens: 3000 },
          });
          const result = await model.generateContent(prompt);
          const raw = result.response.text().trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
          const parsed = JSON.parse(raw);
          if (!parsed.script || !parsed.title) throw new Error('Gemini returned an incomplete story.');
          return NextResponse.json({
            title: String(parsed.title).slice(0, 180),
            script: String(parsed.script).slice(0, 12000),
            moral: String(parsed.moral || '').slice(0, 1000),
            characters: Array.isArray(parsed.characters) ? parsed.characters.slice(0, 20) : [],
            environments: Array.isArray(parsed.environments) ? parsed.environments.slice(0, 20) : [],
            props: Array.isArray(parsed.props) ? parsed.props.slice(0, 40) : [],
            model: modelName,
          });
        } catch (error) {
          lastError = error?.message || lastError;
          if (/quota|429|rate.?limit/i.test(lastError)) break;
        }
      }
    }
    console.error('[camera-animation] Gemini script generation failed:', lastError.slice(0, 300));
    return NextResponse.json({ error: 'Gemini could not generate the story right now. Check the Gemini key/quota and try again.' }, { status: 502 });
  } catch (error) {
    console.error('[camera-animation] story route error:', error);
    return NextResponse.json({ error: 'Could not generate the story.' }, { status: 500 });
  }
}
