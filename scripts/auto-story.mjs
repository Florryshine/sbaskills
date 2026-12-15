// Usage: ENGINE=story|stick|zach|motion TOPIC="..." [DURATION=60 AUDIENCE="..." STYLE="..." ORIENTATION=9:16] node scripts/auto-story.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EdgeTTS } from 'edge-tts-universal';
import { normalizeStoryProject } from '../lib/story-animation/schema.mjs';

const { ENGINE = 'story', TOPIC, DURATION = '60', AUDIENCE = 'secondary school students', STYLE = 'you decide', ORIENTATION = '9:16' } = process.env;
if (!['story', 'stick', 'zach', 'motion'].includes(ENGINE)) throw new Error(`Unsupported ENGINE: ${ENGINE}`);
const pick = (v) => String(v || '').split(',')[0].trim();

async function ask(prompt) {
  const errors = [];
  const gemini = pick(process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEYS);
  const groq = pick(process.env.GROQ_API_KEY || process.env.GROQ_API_KEYS);
  const providers = [
    gemini && [`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, gemini, pick(process.env.GEMINI_MODELS) || 'gemini-2.5-flash'],
    groq && ['https://api.groq.com/openai/v1/chat/completions', groq, process.env.GROQ_MODEL || 'openai/gpt-oss-120b'],
  ].filter(Boolean);
  for (const [url, key, model] of providers) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0.9, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }) });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      const data = JSON.parse((await res.json()).choices[0].message.content);
      if (!(data.scenes?.length >= 3) || data.scenes.some((s) => !s.narration)) throw new Error('incomplete script');
      return data;
    } catch (e) { errors.push(`${model}: ${e.message}`); }
  }
  throw new Error(`Script generation failed. ${errors.join(' | ') || 'Set GEMINI_API_KEY or GROQ_API_KEY.'}`);
}

async function main() {
  if (!TOPIC) throw new Error('TOPIC is required.');
  const count = Math.max(4, Math.min(30, Math.round(Number(DURATION) / 7)));
  const visualDirection = ENGINE === 'stick'
    ? 'Design for a hand-drawn stick-figure animation on warm off-white paper. Use simple readable actions, expressive poses, and clear visual metaphors.'
    : 'Choose a distinctive dark-background palette that suits this topic and vary actions and visuals.';
  const plan = await ask(`You are creative director of an educational animation. Topic: ${TOPIC}. Audience: ${AUDIENCE}. Style: ${STYLE}.
Write an accurate, engaging story (hook, build, payoff) in ${count} scenes, about ${Math.round(Number(DURATION) * 2.4)} spoken words in total. ${visualDirection}
Return JSON: {"title","voice":"female"|"male","theme":{"background","accent","text","secondary"} (6-digit hex),"characters":[{"name","color"}],
"scenes":[{"location","narration" (max 450 chars),"caption" (max 60 chars),"action": idle|look|bounce|grow|wave|walk|point,"mood": wonder|curious|hope|brave|happy|serious,"visual": soil|roots|rain|sprout|sunrise|classroom|city|abstract}]}`);

  const project = normalizeStoryProject({ ...plan, orientation: ORIENTATION });
  const voice = plan.voice === 'male' ? 'en-NG-AbeoNeural' : 'en-NG-EzinneNeural';
  for (const [i, scene] of project.scenes.entries()) {
    const out = await new EdgeTTS(scene.narration, voice).synthesize();
    const audio = Buffer.from(await out.audio.arrayBuffer());
    if (!audio.length) throw new Error(`Empty narration for scene ${i + 1}`);
    const last = out.subtitle?.at(-1);
    const seconds = Math.max(audio.length / 6000, last ? (last.offset + last.duration) / 1e7 : 0);
    scene.duration = Math.ceil((seconds + 0.4) * 30) / 30;
    scene.audio = `data:audio/mpeg;base64,${audio.toString('base64')}`;
  }

  const { bundle } = await import('@remotion/bundler');
  const { renderMedia, selectComposition } = await import('@remotion/renderer');
  let id = { stick: 'SBAStickFigure', zach: 'SBAZach3D' }[ENGINE] || 'SBAStoryAnimation';
  let inputProps = { project };
  if (ENGINE === 'motion') {
    const { buildCreativeDirection } = await import('../lib/motion/direction-engine.js');
    const args = { scriptText: project.scenes.map((s) => s.narration).join(' '), topic: TOPIC, seed: Date.now() % 1e9, maxScenes: 40 };
    const narration = {}, narrationDurations = {};
    for (const s of buildCreativeDirection(args).scenes) {
      const out = await new EdgeTTS(s.narration, voice).synthesize();
      const audio = Buffer.from(await out.audio.arrayBuffer());
      narration[s.id] = { url: `data:audio/mpeg;base64,${audio.toString('base64')}` };
      narrationDurations[s.id] = audio.length / 6000 + 0.4;
    }
    id = 'MotionGraphicsVideo';
    inputProps = { spec: buildCreativeDirection({ ...args, narrationDurations }), audio: { narration } };
  }
  const serveUrl = await bundle({ entryPoint: path.resolve('remotion/index.js') });
  const chromiumOptions = { gl: 'swangle' };
  const composition = await selectComposition({ serveUrl, id, inputProps, chromiumOptions });
  await mkdir('out', { recursive: true });
  const outputName = { stick: 'stick-figure', zach: 'zach-3d', motion: 'motion-graphics' }[ENGINE] || 'story';
  const file = path.resolve(`out/${outputName}.mp4`);
  await renderMedia({ chromiumOptions, serveUrl, composition, inputProps, codec: 'h264', outputLocation: file });
  await writeFile('out/project.json', JSON.stringify({ ...project, scenes: project.scenes.map(({ audio, ...s }) => s) }, null, 2));

  if (process.env.R2_BUCKET_NAME) {
    const { uploadFinalVideo } = await import('../lib/storage/videoStorage.js');
    const slug = TOPIC.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    const result = await uploadFinalVideo({ storagePath: `${({stick:'stick-figure',zach:'zach-3d',motion:'motion-graphics'}[ENGINE] || 'story-motion')}/${Date.now()}-${slug}.mp4`, buffer: await readFile(file) });
    console.log('Saved:', result.url || result.publicUrl || JSON.stringify(result));
  } else console.log('Storage not configured; video is at', file);
}
main().catch((e) => { console.error(e); process.exit(1); });
